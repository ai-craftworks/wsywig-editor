# Editor

A drop-in rich text editor with a real code editor built in — CodeMirror 6, One Dark
theme, line numbers, per-block language switching — plus image upload/paste/drag-drop.
**Everything is bundled from npm at build time. Nothing loads from a CDN at runtime.**

---

## 1. Install & build

```bash
npm install       # pulls Quill + CodeMirror + esbuild — all from npm, nothing else
npm run build     # bundles everything into dist/editor.bundle.js + dist/editor.bundle.css
```

That's it. `dist/editor.bundle.js` and `dist/editor.bundle.css` are self-contained —
copy just those two files anywhere and use them. No `<script src="https://…">` ever.

Re-run `npm run build` any time you change something in `src/`.

```
editor-project/
├── package.json
├── build.js              ← esbuild config
├── src/
│   ├── editor.js          the Editor class
│   ├── editor-custom.css  its visual styling
│   └── codeblock.js       the CodeMirror code-block embed
├── dist/                  ← what you actually ship
│   ├── editor.bundle.js
│   └── editor.bundle.css
└── demo.html              working preview, open it directly
```

## 2. Use it on any page

```html
<link rel="stylesheet" href="dist/editor.bundle.css" />
<div id="editor"></div>
<input type="hidden" name="content" />

<script src="dist/editor.bundle.js"></script>
<script>
  const editor = new Editor("#editor", { placeholder: "Write something…" });
  editor.attachInput(document.querySelector('input[name="content"]'));
  editor.init();

  editor.on("change", ({ html }) => {
    console.log("content changed:", html);
  });
</script>
```

`attachInput()` keeps the hidden input's `.value` in sync automatically — it posts
naturally inside any `<form>`, no extra wiring needed.

---

## 3. Using the rich text side

Standard formatting toolbar: headings (H1–H3), bold/italic/underline/strike, text and
highlight color, bullet/numbered/checklist lists, indent, alignment, blockquotes, links,
inline `code` spans, clear formatting, and undo/redo (Ctrl/Cmd+Z).

Images: click the image icon in the toolbar, **or** paste an image from your clipboard,
**or** drag a file onto the editor. All three go through the same path — by default the
image is embedded as base64 (works offline, zero backend), or you can redirect it to your
own upload endpoint:

```js
editor.setImageUploadHandler(async (file) => {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch("/api/upload", { method: "POST", body: form });
  const { url } = await res.json();
  return url; // Editor inserts this URL instead of a base64 blob
});
```

---

## 4. Using the code editor

Click the `</>` button in the toolbar (next to the image button) to drop in a **real
code editor block** — this is a full CodeMirror 6 instance, not just a colored `<pre>`:

- **Line numbers** in a gutter on the left, like a real IDE
- **One Dark theme** — dark background, proper syntax-colored tokens (keywords, strings,
  functions, etc. all get distinct colors)
- **Bracket matching, auto-closing brackets, code folding, multi-cursor selection** — all
  the "real code editor" behavior, courtesy of CodeMirror's `basicSetup`
- **Tab** indents instead of leaving the field
- A small header bar on each block has:
  - a **language picker** — 23 curated languages (JS/TS, Python, PHP, Java, Go, Rust,
    C/C++/C#, Ruby, Swift, Kotlin, SQL, Bash, JSON, YAML, HTML, CSS, Markdown, Dockerfile,
    Nginx, TOML, or Plain text). Changing it re-highlights that block live.
  - a **Copy** button

You can also insert one programmatically:

```js
editor.insertCodeBlock('function add(a, b) {\n  return a + b;\n}', "javascript");
```

**How it's stored:** while you're editing, each block is a live CodeMirror instance. When
you call `editor.getHTML()` (or read the hidden input), code blocks are serialized as
clean, portable markup — not the live editor's internal DOM:

```html
<pre class="ed-code-export" data-lang="javascript"><code>function add(a, b) {
  return a + b;
}</code></pre>
```

That's safe to store in a database or render elsewhere. If you feed that HTML back into
`editor.setHTML(...)`, it's automatically turned back into a live, editable CodeMirror
block with the right language already selected.

---

## API reference

| Method | What it does |
|---|---|
| `attachInput(el)` | Binds a hidden input/textarea; kept in sync with the editor's HTML on every change. |
| `init()` | Builds the UI. Returns a Promise. |
| `getHTML()` / `setHTML(html)` | Read or replace the document as clean HTML (code blocks serialized as `<pre data-lang>`). |
| `getText()` | Plain-text content, no markup. |
| `getDelta()` / `setDelta(delta)` | Read/replace as a Quill Delta (structured JSON). |
| `isEmpty()` | True if there's no text, image, or code block. |
| `insertImage(url)` | Insert an image by URL at the cursor. |
| `setImageUploadHandler(fn)` | Override how images are persisted (see above). |
| `insertCodeBlock(code, language)` | Insert a CodeMirror-backed code block. |
| `focus()` / `blur()` | Move focus in/out of the editor. |
| `enable()` / `disable()` | Toggle read-only mode. |
| `on(event, fn)` / `off(event, fn)` | Subscribe/unsubscribe. Events: `ready`, `change`, `text-change`, `selection-change`, `focus`, `blur`, `image-added`, `error`, `destroy`. |
| `destroy()` | Tears down the editor and empties the mount node. |

---

## Notes & trade-offs

- **Bundle size:** `dist/editor.bundle.js` is ~1.9MB minified (Quill + CodeMirror + all
  23 languages' grammars). That's normal for a bundled code-editor-grade tool and fine for
  an internal/self-hosted app. If you want it smaller, trim the language list in
  `src/codeblock.js` (`CODE_LANGUAGES`) — each removed language drops its grammar from the
  bundle on the next `npm run build`.
- **Not included:** tables. Quill 1.3.7 doesn't support them natively — `quill-better-table`
  is the usual add-on if you need this later.
- **Browser support:** modern evergreen browsers (the build targets Chrome/Firefox/Safari
  from the last few years). No IE11.
