import Quill from "quill";
import "quill/dist/quill.snow.css";
import "./editor-custom.css";
import { CodeBlockEmbed, serializeCodeBlockNode } from "./codeblock.js";

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

class Emitter {
  constructor() { this._h = {}; }
  on(evt, fn) { (this._h[evt] ||= new Set()).add(fn); return this; }
  off(evt, fn) { if (this._h[evt]) fn ? this._h[evt].delete(fn) : delete this._h[evt]; return this; }
  emit(evt, payload) {
    (this._h[evt] || []).forEach((fn) => {
      try { fn(payload); } catch (e) { console.error("[Editor] listener error:", e); }
    });
  }
}

export class Editor extends Emitter {
  /**
   * @param {string|HTMLElement} target
   * @param {Object} [opts]
   * @param {string} [opts.placeholder]
   * @param {boolean} [opts.readOnly]
   * @param {number}  [opts.maxImageSizeMB]
   * @param {Function} [opts.imageUploadHandler]  async (file) => url
   */
  constructor(target, opts = {}) {
    super();
    this.mount = typeof target === "string" ? document.querySelector(target) : target;
    if (!this.mount) throw new Error("Editor: mount target not found: " + target);

    this.opts = Object.assign({
      placeholder: "Start writing…",
      readOnly: false,
      maxImageSizeMB: 8,
      imageUploadHandler: null,
    }, opts);

    this.quill = null;
    this._input = null;
    this._ready = false;
  }

  // ---- public API ----------------------------------------------------

  attachInput(inputEl) {
    this._input = typeof inputEl === "string" ? document.querySelector(inputEl) : inputEl;
    if (this._input && this._input.value) this._pendingValue = this._input.value;
    return this;
  }

  async init() {
    this._buildChrome();
    this._initQuill();
    this._wireCore();
    this._wireImages();
    this._wireCodeButton();

    this.mount.__editorInstance = this; // code-block embeds look this up to report changes

    if (this._pendingValue) this.setHTML(this._pendingValue);

    this._ready = true;
    this.emit("ready", { editor: this });
    return this;
  }

  /** Clean, portable HTML — code blocks are serialized as <pre data-lang="…"><code>…</code></pre>,
   *  not as the live CodeMirror DOM. Safe to store or POST. */
  getHTML() {
    const clone = this.quill.root.cloneNode(true);
    clone.querySelectorAll(".ed-cm-block").forEach((node) => {
      const replacement = document.createElement("div");
      replacement.innerHTML = serializeCodeBlockNode(node);
      node.replaceWith(replacement.firstElementChild);
    });
    return clone.innerHTML;
  }

  setHTML(html) {
    this.quill.clipboard.dangerouslyPasteHTML(html || "");
    this._syncInput();
    return this;
  }

  getText() { return this.quill.getText(); }
  getDelta() { return this.quill.getContents(); }
  setDelta(delta) { this.quill.setContents(delta); this._syncInput(); return this; }

  isEmpty() {
    return this.quill.getText().trim().length === 0 &&
      !this.quill.root.querySelector("img") &&
      !this.quill.root.querySelector(".ed-cm-block");
  }

  focus() { this.quill.focus(); return this; }
  blur() { document.activeElement && document.activeElement.blur(); return this; }
  enable() { this.quill.enable(true); return this; }
  disable() { this.quill.enable(false); return this; }

  setImageUploadHandler(fn) { this.opts.imageUploadHandler = fn; return this; }

  insertImage(url) {
    const range = this.quill.getSelection(true) || { index: this.quill.getLength() };
    this.quill.insertEmbed(range.index, "image", url, "user");
    this.quill.setSelection(range.index + 1, 0);
    return this;
  }

  /** Insert a new CodeMirror-backed code block at the cursor. */
  insertCodeBlock(code = "", language = "javascript") {
    const range = this.quill.getSelection(true) || { index: this.quill.getLength() };
    this.quill.insertEmbed(range.index, "code-block", { code, language }, "user");
    this.quill.insertText(range.index + 1, "\n", "user");
    this.quill.setSelection(range.index + 2, 0);
    return this;
  }

  destroy() {
    this.mount.innerHTML = "";
    this._ready = false;
    this.emit("destroy", {});
  }

  // ---- internal: DOM scaffold -----------------------------------------

  _buildChrome() {
    this.mount.classList.add("ed-root");
    this.mount.innerHTML = `
      <div class="ed-toolbar">
        <span class="ql-formats">
          <select class="ql-header">
            <option value="1"></option><option value="2"></option><option value="3"></option><option selected></option>
          </select>
        </span>
        <span class="ql-formats">
          <button class="ql-bold"></button>
          <button class="ql-italic"></button>
          <button class="ql-underline"></button>
          <button class="ql-strike"></button>
        </span>
        <span class="ql-formats">
          <select class="ql-color"></select>
          <select class="ql-background"></select>
        </span>
        <span class="ql-formats">
          <button class="ql-list" value="ordered"></button>
          <button class="ql-list" value="bullet"></button>
          <button class="ql-list" value="check"></button>
          <button class="ql-indent" value="-1"></button>
          <button class="ql-indent" value="+1"></button>
        </span>
        <span class="ql-formats">
          <select class="ql-align"></select>
          <button class="ql-blockquote"></button>
          <button class="ql-code"></button>
        </span>
        <span class="ql-formats">
          <button class="ql-link"></button>
          <button class="ed-btn-image" type="button" title="Insert image">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>
          </button>
          <button class="ed-btn-codeblock" type="button" title="Insert code block">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>
          </button>
        </span>
        <span class="ql-formats">
          <button class="ql-clean"></button>
        </span>
      </div>
      <div class="ed-dropzone">
        <div class="ed-body"></div>
      </div>
      <div class="ed-footer">
        <span><span class="ed-status-dot"></span><span class="ed-status-text">Ready</span></span>
        <span class="ed-word-count">0 words</span>
      </div>
    `;
    this._toolbarEl = this.mount.querySelector(".ed-toolbar");
    this._bodyEl = this.mount.querySelector(".ed-body");
    this._dropzoneEl = this.mount.querySelector(".ed-dropzone");
    this._footerText = this.mount.querySelector(".ed-status-text");
    this._footerDot = this.mount.querySelector(".ed-status-dot");
    this._wordCountEl = this.mount.querySelector(".ed-word-count");
    this._imageBtn = this.mount.querySelector(".ed-btn-image");
    this._codeBtn = this.mount.querySelector(".ed-btn-codeblock");
  }

  _initQuill() {
    this.quill = new Quill(this._bodyEl, {
      theme: "snow",
      placeholder: this.opts.placeholder,
      readOnly: this.opts.readOnly,
      modules: {
        toolbar: this._toolbarEl,
        clipboard: { matchVisual: false },
      },
    });
    this._toolbarEl.classList.add("ql-toolbar", "ql-snow");
    this._bodyEl.classList.add("ql-container", "ql-snow");

    // Convert plain <pre data-lang="…"> (our own export format, and anything
    // pasted in from elsewhere) into a real code-block embed on paste/setHTML.
    this.quill.clipboard.addMatcher("pre", (node, delta) => {
      const Delta = Quill.import("delta");
      const lang = node.getAttribute("data-lang") || "plaintext";
      const code = node.textContent.replace(/\n$/, "");
      return new Delta().insert({ "code-block": { code, language: lang } });
    });
  }

  // ---- internal: core events ------------------------------------------

  _wireCore() {
    this.quill.on("text-change", (delta, oldDelta, source) => {
      this._syncInput();
      this._updateWordCount();
      this.emit("text-change", { delta, oldDelta, source });
      this.emit("change", { html: this.getHTML(), text: this.getText(), delta: this.getDelta(), source });
    });

    this.quill.on("selection-change", (range, oldRange, source) => {
      this.emit("selection-change", { range, oldRange, source });
      if (range) this.emit("focus", {}); else this.emit("blur", {});
    });

    this._updateWordCount();
  }

  /** Called by a CodeBlockEmbed instance when its CodeMirror content changes
   *  (those edits happen inside a contenteditable="false" island, so Quill's
   *  own text-change never fires for them). */
  _onCodeBlockChange() {
    this._syncInput();
    this._updateWordCount();
    this.emit("change", { html: this.getHTML(), text: this.getText(), delta: this.getDelta(), source: "user" });
  }

  _syncInput() {
    if (!this._input) return;
    this._footerDot.classList.add("ed-saving");
    this._input.value = this.getHTML();
    this._input.dispatchEvent(new Event("input", { bubbles: true }));
    this._input.dispatchEvent(new Event("change", { bubbles: true }));
    clearTimeout(this._saveTimer);
    this._footerText.textContent = "Saving…";
    this._saveTimer = setTimeout(() => {
      this._footerDot.classList.remove("ed-saving");
      this._footerText.textContent = "Saved";
    }, 260);
  }

  _updateWordCount() {
    const words = this.getText().trim().split(/\s+/).filter(Boolean).length;
    this._wordCountEl.textContent = `${words} word${words === 1 ? "" : "s"}`;
  }

  // ---- internal: images ------------------------------------------------

  _wireImages() {
    this._imageBtn.addEventListener("click", () => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "image/*";
      input.onchange = () => input.files[0] && this._handleImageFile(input.files[0]);
      input.click();
    });

    this._bodyEl.addEventListener("paste", (e) => {
      const items = (e.clipboardData || {}).items || [];
      for (const item of items) {
        if (item.type && item.type.startsWith("image/")) {
          e.preventDefault();
          this._handleImageFile(item.getAsFile());
          return;
        }
      }
    });

    ["dragenter", "dragover"].forEach((evt) =>
      this._dropzoneEl.addEventListener(evt, (e) => { e.preventDefault(); this._dropzoneEl.classList.add("ed-dragging"); })
    );
    ["dragleave", "dragend"].forEach((evt) =>
      this._dropzoneEl.addEventListener(evt, () => this._dropzoneEl.classList.remove("ed-dragging"))
    );
    this._dropzoneEl.addEventListener("drop", (e) => {
      e.preventDefault();
      this._dropzoneEl.classList.remove("ed-dragging");
      const file = e.dataTransfer.files && e.dataTransfer.files[0];
      if (file && file.type.startsWith("image/")) this._handleImageFile(file);
    });
  }

  async _handleImageFile(file) {
    if (!file) return;
    const maxBytes = this.opts.maxImageSizeMB * 1024 * 1024;
    if (file.size > maxBytes) {
      this.emit("error", { message: `Image exceeds ${this.opts.maxImageSizeMB}MB limit`, file });
      return;
    }

    const range = this.quill.getSelection(true) || { index: this.quill.getLength() };
    const placeholderUrl = "data:image/svg+xml;utf8," + encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='1' height='1'/>`);
    this.quill.insertEmbed(range.index, "image", placeholderUrl, "user");
    const [imgBlot] = this.quill.getLeaf(range.index);
    const imgEl = imgBlot && imgBlot.domNode;
    if (imgEl) imgEl.classList.add("ed-img-uploading");
    this.quill.setSelection(range.index + 1, 0);

    try {
      const url = this.opts.imageUploadHandler ? await this.opts.imageUploadHandler(file) : await fileToDataUrl(file);
      if (imgEl) { imgEl.src = url; imgEl.classList.remove("ed-img-uploading"); }
      this.emit("image-added", { url, file });
      this._syncInput();
    } catch (err) {
      if (imgEl) imgEl.remove();
      this.emit("error", { message: "Image upload failed", error: err, file });
    }
  }

  // ---- internal: code block insertion -----------------------------------

  _wireCodeButton() {
    this._codeBtn.addEventListener("click", () => this.insertCodeBlock());
  }
}

if (typeof window !== "undefined") window.Editor = Editor;
export default Editor;
