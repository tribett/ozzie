// What a browser may take from the page about each form field, for the tests that no name and nothing read from a card
// is in it (privacy review of the phone apps, M1a; docs/planning/mobile-cards.md, "Autofill, content capture and the
// assistant"). On Android, Chromium's Autofill sends Google a query for every form on a page, with signatures of each
// form and field, hashes of the form's button titles, and each field's type, autocomplete attribute and pattern; from
// web view 149 by default (an experiment can turn it on earlier) it adds 3-bit hashes of each field's id, name, label,
// aria label, aria description and placeholder (Chromium components/autofill/core/browser/crowdsourcing/
// autofill_crowdsourcing_encoding.cc), and its votes carry a select's first, second and last option.
//
// What this models, read from the fake DOM (a model of Chromium's rules, not Chromium itself; wider where simpler):
// - every attribute above (and its class, title and list), the form's own id and name, and the text, value, title and
//   aria label of every button in the field's form (or on the page, for a field outside a form);
// - the field's <label> (for= or around it);
// - without one, what Chromium infers (components/autofill/content/renderer/form_autofill_util.cc,
//   InferLabelForElement), in this order, the first that has text being the label: the text just before the field, the
//   placeholder, the aria label, the value attribute, the element just after it (a label laid over the field), then the
//   nearest <div>, <td>, <dd> or <li> around it that has text, going on up past empty ones, with a cell's whole row and
//   its table's first row, and for a <div> the text of the elements before it, then before its parent, and so on up
//   (Chromium's div table). Not modelled: layout (Chromium takes the element after only when it is drawn over the
//   field; this always does), Chromium's limits on how far it looks (this takes all the text instead), and the exact
//   order of the last steps across Chromium versions.
/** A node of the fake DOM (test/fake-dom.ts), as far as this needs it. */
type Node = {
  nodeType: number; nodeValue?: string | null; tagName?: string; parentNode: Node | null; childNodes: Node[];
  getAttribute?: (name: string) => string | null;
  /** An input's value and default value, which React sets as properties (the fake DOM has no attribute for them). */
  value?: unknown; defaultValue?: unknown;
};

const FIELD = /^(INPUT|SELECT|TEXTAREA)$/u;
const INLINE = /^(B|STRONG|SPAN|FONT)$/u;
const attr = (n: Node, name: string) => n.getAttribute?.(name) ?? null;
const all = (n: Node): Node[] => [n, ...n.childNodes.flatMap(all)];
/**
 * An input's value attribute, as a browser has it. React keeps it in step with the value it gives the input (it sets
 * `defaultValue`, which a browser reflects as the attribute); the fake DOM keeps both as plain properties, so they are
 * read here as the attribute would be.
 */
const valueAttribute = (n: Node): string => {
  const prop = (v: unknown) => typeof v === "string" ? v : null;
  return attr(n, "value") ?? (n.tagName === "INPUT" ? prop(n.defaultValue) ?? prop(n.value) : null) ?? "";
};
/** The text under `n`, leaving out fields and what they hold (a select's options), as Chromium's FindChildText does. */
const text = (n: Node): string => n.nodeType === 3 ? n.nodeValue ?? ""
  : FIELD.test(n.tagName ?? "") ? "" : n.childNodes.map(text).join("");
const clean = (s: string) => s.replace(/\s+/gu, " ").trim();

/** Chromium's InferLabelFromPrevious: plain text and inline elements just before the field, or a <p> or <label>. */
function previous(field: Node): string {
  const siblings = field.parentNode?.childNodes ?? [];
  let label = "";
  for (let i = siblings.indexOf(field) - 1; i >= 0; i--) {
    const s = siblings[i]!;
    if (s.nodeType === 8) continue;
    if (s.nodeType === 3 || INLINE.test(s.tagName ?? "")) { label = `${text(s)} ${label}`; continue; }
    if (clean(label)) break;
    if (s.tagName === "IMG" || s.tagName === "BR") continue;
    if (s.tagName === "P" || s.tagName === "LABEL") return text(s);
    break;
  }
  return label;
}

/** The element just after `field` among its siblings (text between them included): a label drawn over the field. */
function next(field: Node): string {
  const siblings = field.parentNode?.childNodes ?? [];
  let label = "";
  for (const s of siblings.slice(siblings.indexOf(field) + 1)) {
    if (s.nodeType === 8) continue;
    label += ` ${text(s)}`;
    if (s.nodeType === 1) break;
  }
  return label;
}

/** Chromium's div table, more widely: the text of the elements before `div`, then before each of its parents. */
function before(div: Node): string {
  const out: string[] = [];
  for (let at: Node | null = div; at?.parentNode; at = at.parentNode) {
    const siblings = at.parentNode.childNodes;
    for (const s of siblings.slice(0, siblings.indexOf(at))) out.push(text(s));
  }
  return out.join(" ");
}

const BUTTON = (n: Node) => n.tagName === "BUTTON" || (n.tagName === "INPUT" && /^(submit|button|reset|image)$/u.test(attr(n, "type") ?? ""));

/** Each field under `root` (but a hidden input), with every piece of text a browser may take as being about it. */
export function fieldWords(root: Node): { field: string; words: string[] }[] {
  const nodes = all(root);
  const byId = (id: string) => nodes.find(n => attr(n, "id") === id);
  const byIds = (ids: string | null) => (ids ?? "").split(/\s+/u).filter(Boolean).map(id => { const n = byId(id); return n ? text(n) : ""; }).join(" ");
  return nodes.filter(n => FIELD.test(n.tagName ?? "") && attr(n, "type") !== "hidden").map(field => {
    const id = attr(field, "id");
    const words: string[] = [];
    for (const name of ["id", "name", "class", "placeholder", "aria-label", "aria-description", "title", "autocomplete", "pattern", "list", "type"]) {
      words.push(attr(field, name) ?? "");
    }
    // The form's: its id and name, and its buttons' titles (a field outside any form: the page's buttons).
    let form: Node | null = field.parentNode;
    while (form && form.tagName !== "FORM") form = form.parentNode;
    if (form) words.push(attr(form, "id") ?? "", attr(form, "name") ?? "");
    for (const b of all(form ?? root).filter(BUTTON)) words.push(text(b), valueAttribute(b), attr(b, "title") ?? "", attr(b, "aria-label") ?? "");
    // aria-labelledby is Chromium's aria label when it has text; aria-describedby its aria description.
    words.push(byIds(attr(field, "aria-labelledby")), byIds(attr(field, "aria-describedby")));
    // A datalist's choices, and a select's options (text and value).
    const list = attr(field, "list");
    for (const n of [field, ...(list ? [byId(list)].filter((n): n is Node => !!n) : [])]) {
      for (const o of all(n).filter(o => o.tagName === "OPTION" || o.tagName === "OPTGROUP")) words.push(attr(o, "label") ?? "", attr(o, "value") ?? "", text(o));
    }
    // Its labels: a <label for> it, and a <label> around it.
    let label = nodes.filter(n => n.tagName === "LABEL" && id !== null && attr(n, "for") === id).map(text).join(" ");
    for (let up = field.parentNode; up; up = up.parentNode) if (up.tagName === "LABEL") label += ` ${text(up)}`;
    words.push(label);
    // Without one, what Chromium infers, in its order; the first that has text is the label.
    if (!clean(label)) {
      const inferred = [previous(field), attr(field, "placeholder") ?? "", attr(field, "aria-label") ?? "", valueAttribute(field), next(field)];
      let ancestor = "";
      for (let up = field.parentNode; up && !clean(ancestor); up = up.parentNode) {
        if (up.tagName === "FIELDSET") break;
        if (/^(DIV|TD|DD|LI)$/u.test(up.tagName ?? "")) {
          // A cell: its whole row too, and the table's first row (its column's header). A div: what comes before it.
          // An empty one: on up.
          const row = up.tagName === "TD" ? up.parentNode : null;
          const table = row ? all(row.parentNode?.parentNode ?? row).find(n => n.tagName === "TR") : null;
          ancestor = [text(up), row ? text(row) : "", table ? text(table) : "", up.tagName === "DIV" ? before(up) : ""].join(" ");
        }
      }
      inferred.push(ancestor);
      words.push(inferred.find(w => clean(w)) ?? "");
    }
    return { field: `${field.tagName}${id ? `#${id}` : ""}${attr(field, "aria-label") ? `[${attr(field, "aria-label")}]` : ""}`, words: words.map(clean).filter(Boolean) };
  });
}

/** Each field whose words contain any of `secrets`, with the words that do: [] when none does. */
export function fieldsSaying(root: Node, secrets: readonly string[]): { field: string; said: string[] }[] {
  const wanted = secrets.map(s => s.trim()).filter(s => s.length > 2);
  return fieldWords(root).flatMap(({ field, words }) => {
    const said = words.filter(w => wanted.some(s => w.toLowerCase().includes(s.toLowerCase())));
    return said.length ? [{ field, said }] : [];
  });
}
