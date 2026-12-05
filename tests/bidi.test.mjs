import assert from "node:assert/strict";
import test from "node:test";
import { findDirectionControls, inspectMessage } from "../src/contract/index.mjs";
import { messages } from "../src/contract/lightbox.mjs";
import { resolveMessage, resolveMessageParts } from "../src/runtime/messages.mjs";
import { offlineAdapter } from "../src/suggest/offline.mjs";

const arabicCatalog = {
  locale: "ar",
  entries: Object.fromEntries(Object.keys(messages).map((key) =>
    [key, offlineAdapter.propose({ locale: "ar", key, brief: "standard" })[0].forms])),
};
const mixedArgs = { album: "مرصد North-12", code: "AX-09/42", owner: "Noor يوسف", count: 2 };

test("direction control detector covers marks, embeddings and isolates with code points", () => {
  assert.deepEqual(findDirectionControls("x‎y‏z").map((hit) => hit.code), ["U+200E", "U+200F"]);
  assert.deepEqual(findDirectionControls("a‪b‬c").map((hit) => hit.code), ["U+202A", "U+202C"]);
  assert.deepEqual(findDirectionControls("x‮y‬z").map((hit) => hit.code), ["U+202E", "U+202C"]);
  assert.deepEqual(findDirectionControls("⁦a⁩").map((hit) => hit.code), ["U+2066", "U+2069"]);
  assert.deepEqual(findDirectionControls("رمز المشاركة: ({code})"), []);
  assert.deepEqual(findDirectionControls("Album : {album}"), []);
});

test("manual direction controls on the share parameters are flagged on the text branch", () => {
  const cases = [
    ["share.code", "رمز المشاركة: (‎{code}‎)", "U+200E"],
    ["share.code", "رمز المشاركة: (‏{code}‏)", "U+200F"],
    ["share.code", "‮{code}‬", "U+202E"],
    ["share.note", "استشر ‏{owner}‏ قبل إعادة الإرسال.", "U+200F"],
    ["share.note", "⁦{owner}⁩ قبل الإرسال.", "U+2066"],
  ];
  for (const [key, text, code] of cases) {
    const issues = inspectMessage(key, "ar", { text });
    const directional = issues.filter((issue) => /directional/i.test(issue.detail));
    assert.ok(directional.length, key + " should report a direction issue");
    assert.equal(directional[0].branch, "text", key + " must name the offending branch");
    assert.ok(directional[0].detail.includes(code), key + " should name the control " + code);
  }
  // The clean approved product wording stays contract-clean.
  assert.deepEqual(inspectMessage("share.code", "ar", arabicCatalog.entries["share.code"]), []);
  assert.deepEqual(inspectMessage("share.note", "ar", arabicCatalog.entries["share.note"]), []);
});

test("resolved segments keep template punctuation and each parameter as its own segment", () => {
  const code = resolveMessageParts(arabicCatalog, "share.code", mixedArgs);
  assert.equal(code.text, "رمز المشاركة: (AX-09/42)");
  assert.deepEqual(code.segments, [
    { kind: "text", text: "رمز المشاركة: (" },
    { kind: "parameter", name: "code", text: "AX-09/42" },
    { kind: "text", text: ")" },
  ]);
  assert.equal(code.text, resolveMessage(arabicCatalog, "share.code", mixedArgs).text);

  const note = resolveMessageParts(arabicCatalog, "share.note", mixedArgs);
  assert.equal(note.text, "استشر Noor يوسف قبل إعادة الإرسال.");
  assert.deepEqual(note.segments, [
    { kind: "text", text: "استشر " },
    { kind: "parameter", name: "owner", text: "Noor يوسف" },
    { kind: "text", text: " قبل إعادة الإرسال." },
  ]);
  assert.equal(note.text, resolveMessage(arabicCatalog, "share.note", mixedArgs).text);
  // No directional formatting character is ever introduced by resolution.
  for (const record of [code, note]) {
    assert.equal(findDirectionControls(record.text).length, 0);
  }
});

test("number parameters keep locale formatting inside their segment", () => {
  const catalog = { locale: "ar", entries: { "collection.images": arabicCatalog.entries["collection.images"] } };
  const parts = resolveMessageParts(catalog, "collection.images", { count: 11 });
  assert.equal(parts.branch, "many");
  assert.equal(parts.text, "١١ صورة");
  assert.deepEqual(parts.segments.find((segment) => segment.kind === "parameter"),
    { kind: "parameter", name: "count", text: "١١" });
});

test("source fallback segments use the English branch template", () => {
  const parts = resolveMessageParts({ locale: "ar", entries: {} }, "share.code", { code: "LB-7" });
  assert.equal(parts.locale, "en");
  assert.equal(parts.dir, "ltr");
  assert.equal(parts.text, "Share code: (LB-7)");
  assert.deepEqual(parts.segments.map((segment) => segment.text), ["Share code: (", "LB-7", ")"]);
});

test("segment appender builds bdi islands without altering logical text", async () => {
  // Minimal DOM double so the rendering contract runs under plain Node.
  class FakeNode {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.children = [];
      this.attributes = {};
      this.dataset = {};
      this._text = "";
    }
    get textContent() { return this._text; }
    set textContent(value) { this._text = String(value); }
    setAttribute(name, value) { this.attributes[name] = String(value); }
    append(...nodes) { this.children.push(...nodes); }
  }
  const textNode = (text) => ({ nodeType: 3, text });
  const doc = {
    createElement: (tag) => new FakeNode(tag),
    createTextNode: (text) => textNode(text),
  };
  const slot = new FakeNode("p");
  slot.ownerDocument = doc;
  const { appendMessageSegments } = await import("../src/runtime/screen.mjs");
  appendMessageSegments(slot, [
    { kind: "text", text: "رمز المشاركة: (" },
    { kind: "parameter", name: "code", text: "AX-09/42" },
    { kind: "text", text: ")" },
  ]);
  assert.equal(slot.children.length, 3);
  assert.equal(slot.children[0].text, "رمز المشاركة: (");
  const island = slot.children[1];
  assert.equal(island.tagName, "BDI");
  assert.equal(island.attributes.dir, "auto");
  assert.equal(island.dataset.parameter, "code");
  assert.equal(island.textContent, "AX-09/42");
  assert.equal(slot.children[2].text, ")");
});
