// A text field that shows emoji and mentions as they will look, while its value stays plain text: "hi <:party:123>".
import {
  type ClipboardEvent,
  type KeyboardEvent,
  type Ref,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
} from "react";
import { withOwnEmoji } from "./extras.tsx";
import { get, guildOf, hex, nameOf } from "./store.ts";

export interface Piece {
  raw: string;
  kind?: string;
  name?: string;
  id?: string;
}
/** Cuts a text into plain parts and parts that have their own look. */
export function pieces(text: string): Piece[] {
  const out: Piece[] = [];
  let at = 0;
  for (const m of text.matchAll(/<(a?:)(\w{2,32}):(\d{17,20})>|<(@&|@!?|#)(\d{17,20})>/g)) {
    if (m.index > at) {
      out.push({ raw: text.slice(at, m.index) });
    }
    out.push(
      m[1] ? { raw: m[0], kind: m[1], name: m[2], id: m[3] } : { raw: m[0], kind: m[4], id: m[5] },
    );
    at = m.index + m[0].length;
  }
  if (at < text.length) {
    out.push({ raw: text.slice(at) });
  }
  return out;
}

function draw(p: Piece): Node {
  if (!p.kind) {
    return document.createTextNode(p.raw);
  }
  if (p.kind.endsWith(":")) {
    const img = document.createElement("img");
    img.className = "emoji";
    img.src = `/cdn/emojis/${p.id}.${p.kind === "a:" ? "gif" : "png"}`;
    img.alt = `:${p.name}:`;
    img.width = img.height = 22;
    img.dataset.raw = p.raw;
    img.draggable = false;
    return img;
  }
  const s = get();
  const g = guildOf(s);
  const chip = document.createElement("span");
  chip.className = "mention";
  chip.contentEditable = "false";
  chip.dataset.raw = p.raw;
  if (p.kind === "#") {
    chip.textContent = `#${[...(g?.channels ?? []), ...(g?.threads ?? [])].find((c) => c.id === p.id)?.name ?? "unknown"}`;
  } else if (p.kind === "@&") {
    const r = g?.roles.find((x) => x.id === p.id);
    chip.textContent = `@${r?.name ?? "unknown-role"}`;
    if (r?.color) {
      chip.style.color = hex(r.color);
      chip.style.background = `${hex(r.color)}22`;
    }
  } else {
    const u = s.server?.users.find((x) => x.id === p.id);
    chip.textContent = `@${u ? nameOf(u, g) : "unknown-user"}`;
  }
  return chip;
}
/** The text of one part. The last empty line needs a <br> to be visible, and that one is not text. */
const textOf = (n: Node): string =>
  n instanceof HTMLElement
    ? (n.dataset.raw ??
      (n.tagName === "BR" ? (n.dataset.end ? "" : "\n") : [...n.childNodes].map(textOf).join("")))
    : (n.textContent ?? "");

export interface RichField {
  focus(): void;
  setSelectionRange(from: number, to: number): void;
}
export function Rich({
  value,
  onChange,
  onCaret,
  onKeyDown,
  onFiles,
  label,
  placeholder,
  max = 2000,
  autoFocus,
  ref,
}: {
  value: string;
  onChange: (text: string) => void /** Where the text cursor is. */;
  onCaret?: (at: number) => void;
  onKeyDown?: (e: KeyboardEvent) => void;
  onFiles?: (files: FileList) => void;
  label: string;
  placeholder?: string;
  max?: number;
  autoFocus?: boolean;
  ref?: Ref<RichField>;
}) {
  const box = useRef<HTMLDivElement>(null);
  const said = useRef(value);
  const caret = useRef(onCaret);
  caret.current = onCaret;
  // Every new drawing breaks the browser's own undo, so the field has one.
  const past = useRef<{ text: string; at: number; time: number }[]>([
    { text: value, at: value.length, time: 0 },
  ]);
  const next = useRef<{ text: string; at: number; time: number }[]>([]);
  const read = () => {
    const t = textOf(box.current!);
    return t === "\n" &&
      box.current!.childNodes.length === 1 &&
      box.current!.firstChild!.nodeName === "BR"
      ? ""
      : t;
  };
  const paint = (text: string) => {
    const nodes = pieces(text).map(draw);
    if (text.endsWith("\n")) {
      const br = document.createElement("br");
      br.dataset.end = "1";
      nodes.push(br);
    }
    box.current!.replaceChildren(...nodes);
  };
  /** The start and the end of the selection, counted in letters of the value. */
  const selection = (): [number, number] | null => {
    const s = getSelection();
    const root = box.current!;
    if (!s?.rangeCount || !root.contains(s.anchorNode) || !root.contains(s.focusNode)) {
      return null;
    }
    const r = s.getRangeAt(0);
    const count = (node: Node, offset: number) => {
      const before = document.createRange();
      before.setStart(root, 0);
      before.setEnd(node, offset);
      return [...before.cloneContents().childNodes].map(textOf).join("").length;
    };
    return [count(r.startContainer, r.startOffset), count(r.endContainer, r.endOffset)];
  };
  const point = (at: number): [Node, number] => {
    const root = box.current!;
    let left = at;
    for (const [i, n] of [...root.childNodes].entries()) {
      const size = textOf(n).length;
      if (n.nodeType === Node.TEXT_NODE ? left <= size : left < size) {
        return n.nodeType === Node.TEXT_NODE ? [n, left] : [root, i];
      }
      left -= size;
      if (!left && root.childNodes[i + 1]?.nodeType !== Node.TEXT_NODE) {
        return [root, i + 1];
      }
    }
    return [root, root.childNodes.length];
  };
  const select = (from: number, to = from) => {
    const [a, x] = point(from);
    const [b, y] = point(to);
    getSelection()?.setBaseAndExtent(a, x, b, y);
    caret.current?.(from);
  };
  const say = (text: string, at: number) => {
    const last = past.current.at(-1)!;
    const now = Date.now();
    if (text !== last.text) {
      if (now - last.time < 600 && past.current.length > 1) {
        past.current[past.current.length - 1] = { text, at, time: last.time };
      } else {
        past.current.push({ text, at, time: now });
      }
      next.current = [];
      if (past.current.length > 200) {
        past.current.shift();
      }
    }
    said.current = text;
    onChange(text);
    caret.current?.(at);
  };
  const put = (text: string, at: number) => {
    paint(text);
    select(at);
    say(text, at);
  };
  const type = (words: string) => {
    const [from, to] = selection() ?? [said.current.length, said.current.length];
    const room = max - (said.current.length - (to - from));
    const more = words.slice(0, Math.max(0, room));
    put(said.current.slice(0, from) + more + said.current.slice(to), from + more.length);
    // The new line can be below the visible part.
    if (from + more.length === said.current.length) {
      box.current!.scrollTop = box.current!.scrollHeight;
    }
  };
  const history = (back: boolean) => {
    const [from, to] = back ? [past.current, next.current] : [next.current, past.current];
    if (from.length < (back ? 2 : 1)) {
      return;
    }
    to.push(from.pop()!);
    const { text, at } = past.current.at(-1)!;
    paint(text);
    select(at);
    said.current = text;
    onChange(text);
  };
  useImperativeHandle(ref, () => ({
    focus: () => box.current?.focus(),
    setSelectionRange: select,
  }));
  // The value can also change from outside: after sending, from the emoji window, or from a draft.
  useLayoutEffect(() => {
    if (read() !== value || value !== said.current || (!box.current!.childNodes.length && value)) {
      paint(value);
      if (value !== said.current) {
        past.current.push({ text: value, at: value.length, time: 0 });
      }
      said.current = value;
    }
  }, [value]);
  useEffect(() => {
    if (autoFocus) {
      box.current!.focus();
      select(said.current.length);
    }
  }, []);
  useEffect(() => {
    const on = () => {
      const at = box.current && selection();
      if (at) {
        caret.current?.(at[0]);
      }
    };
    document.addEventListener("selectionchange", on);
    return () => document.removeEventListener("selectionchange", on);
  }, []);
  const input = (composing: boolean) => {
    let text = read();
    let at = selection()?.[0] ?? text.length;
    if (!composing) {
      if (text.length > max) {
        return put(said.current, Math.min(at, said.current.length));
      }
      // ":party:" becomes the emoji at the moment of the last ":".
      if (text[at - 1] === ":") {
        const head = withOwnEmoji(text.slice(0, at));
        text = head + text.slice(at);
        at = head.length;
      }
      if (
        !text ||
        text !== read() ||
        pieces(text).filter((p) => p.kind).length !==
          box.current!.querySelectorAll("[data-raw]").length
      ) {
        return put(text, at);
      }
    }
    say(text, at);
  };
  const take = (e: ClipboardEvent, cut: boolean) => {
    const part = selection();
    if (!part || part[0] === part[1]) {
      return;
    }
    e.preventDefault();
    e.clipboardData.setData("text/plain", said.current.slice(...part));
    if (cut) {
      type("");
    }
  };
  return (
    <div
      ref={box}
      className="rich"
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      role="textbox"
      aria-multiline
      aria-label={label}
      aria-placeholder={placeholder}
      data-placeholder={placeholder}
      spellCheck
      onInput={(e) => input((e.nativeEvent as InputEvent).isComposing)}
      onCompositionEnd={() => input(false)}
      onCopy={(e) => take(e, false)}
      onCut={(e) => take(e, true)}
      onPaste={(e) => {
        e.preventDefault();
        if (onFiles && e.clipboardData.files.length) {
          onFiles(e.clipboardData.files);
        } else {
          type(e.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n"));
        }
      }}
      onKeyDown={(e) => {
        const key = e.key.toLowerCase();
        if ((e.ctrlKey || e.metaKey) && !e.altKey && (key === "z" || key === "y")) {
          e.preventDefault();
          return history(key === "z" && !e.shiftKey);
        }
        onKeyDown?.(e);
        if (e.key === "Enter" && !e.defaultPrevented && !e.nativeEvent.isComposing) {
          e.preventDefault();
          type("\n");
        }
      }}
    />
  );
}
