import Quill from "quill";
import { EditorView, basicSetup } from "codemirror";
import { Compartment } from "@codemirror/state";
import { keymap } from "@codemirror/view";
import { indentWithTab } from "@codemirror/commands";
import { LanguageDescription } from "@codemirror/language";
import { languages as LANGUAGE_REGISTRY } from "@codemirror/language-data";
import { oneDark } from "@codemirror/theme-one-dark";

const BlockEmbed = Quill.import("blots/block/embed");

/** Curated languages shown in the picker. Every id here is confirmed to resolve
 *  against @codemirror/language-data (see resolveLanguage below). */
export const CODE_LANGUAGES = [
  ["plaintext", "Plain text"], ["javascript", "JavaScript"], ["typescript", "TypeScript"],
  ["python", "Python"], ["php", "PHP"], ["java", "Java"], ["go", "Go"], ["rust", "Rust"],
  ["c", "C"], ["cpp", "C++"], ["csharp", "C#"], ["ruby", "Ruby"], ["swift", "Swift"],
  ["kotlin", "Kotlin"], ["sql", "SQL"], ["bash", "Bash / Shell"], ["json", "JSON"],
  ["yaml", "YAML"], ["html", "HTML / XML"], ["css", "CSS"], ["markdown", "Markdown"],
  ["dockerfile", "Dockerfile"], ["nginx", "Nginx"], ["toml", "TOML"],
];

const langCache = new Map();

/** Resolve a language id to a CodeMirror extension (empty array = plain text, no highlighting). */
async function resolveLanguage(langId) {
  if (!langId || langId === "plaintext") return [];
  if (langCache.has(langId)) return langCache.get(langId);
  const desc = LanguageDescription.matchLanguageName(LANGUAGE_REGISTRY, langId, true);
  if (!desc) return [];
  const promise = desc.load().then((support) => [support]).catch(() => []);
  langCache.set(langId, promise);
  return promise;
}

// A registry mapping the wrapper DOM node -> live CodeMirror view + compartment,
// so the language <select> and the copy button can reach the right instance.
const liveBlocks = new WeakMap();

export class CodeBlockEmbed extends BlockEmbed {
  static blotName = "code-block";
  static tagName = "div";
  static className = "ed-cm-block";

  static create(value) {
    const node = super.create();
    node.setAttribute("contenteditable", "false");
    node.dataset.lang = (value && value.language) || "plaintext";
    node.dataset.code = (value && value.code) || "";
    return node;
  }

  /** Read back the current value for Quill's delta model. Kept in sync by the
   *  CodeMirror update listener writing into dataset.code on every keystroke. */
  static value(node) {
    return { code: node.dataset.code || "", language: node.dataset.lang || "plaintext" };
  }

  constructor(domNode) {
    super(domNode);
    this._pollMount();
  }

  _pollMount() {
    if (this.domNode.isConnected) {
      this._buildUI();
    } else {
      requestAnimationFrame(() => this._pollMount());
    }
  }

  async _buildUI() {
    if (this.domNode.dataset.mounted) return; // guard against double-mount
    this.domNode.dataset.mounted = "1";

    const initialCode = this.domNode.dataset.code || "";
    const initialLang = this.domNode.dataset.lang || "plaintext";

    const header = document.createElement("div");
    header.className = "ed-code-lang-bar";
    header.innerHTML = `
      <select class="ed-code-lang-select"></select>
      <button type="button" class="ed-code-copy">Copy</button>
    `;
    const select = header.querySelector(".ed-code-lang-select");
    CODE_LANGUAGES.forEach(([val, label]) => {
      const opt = document.createElement("option");
      opt.value = val; opt.textContent = label;
      select.appendChild(opt);
    });
    select.value = initialLang;

    const mount = document.createElement("div");
    mount.className = "ed-cm-mount";

    this.domNode.innerHTML = "";
    this.domNode.appendChild(header);
    this.domNode.appendChild(mount);

    const langCompartment = new Compartment();
    const initialExt = await resolveLanguage(initialLang);

    const view = new EditorView({
      doc: initialCode,
      parent: mount,
      extensions: [
        basicSetup,
        oneDark,
        keymap.of([indentWithTab]),
        langCompartment.of(initialExt),
        EditorView.lineWrapping,
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            this.domNode.dataset.code = update.state.doc.toString();
            this._notifyOwner();
          }
        }),
      ],
    });

    liveBlocks.set(this.domNode, { view, langCompartment });

    select.addEventListener("change", async () => {
      const lang = select.value;
      this.domNode.dataset.lang = lang;
      const ext = await resolveLanguage(lang);
      view.dispatch({ effects: langCompartment.reconfigure(ext) });
      this._notifyOwner();
    });

    header.querySelector(".ed-code-copy").addEventListener("click", () => {
      navigator.clipboard?.writeText(view.state.doc.toString());
      const btn = header.querySelector(".ed-code-copy");
      btn.textContent = "Copied!";
      setTimeout(() => (btn.textContent = "Copy"), 1100);
    });
  }

  /** Tell the owning Editor instance that this block's content changed, so it
   *  can sync the hidden input + fire the "change" event (Quill's own
   *  text-change doesn't fire for edits inside a contenteditable="false" island). */
  _notifyOwner() {
    const root = this.domNode.closest(".ed-root");
    const owner = root && root.__editorInstance;
    if (owner) owner._onCodeBlockChange();
  }
}

Quill.register(CodeBlockEmbed, true);

/** Produce a clean, portable <pre data-lang="…">code</pre> for a given code-block node
 *  (used when serializing the document to HTML for storage/posting). */
export function serializeCodeBlockNode(node) {
  const code = node.dataset.code || "";
  const lang = node.dataset.lang || "plaintext";
  const escaped = code.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<pre class="ed-code-export" data-lang="${lang}"><code>${escaped}</code></pre>`;
}
