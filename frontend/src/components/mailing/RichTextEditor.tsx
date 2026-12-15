import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import TextAlign from '@tiptap/extension-text-align';
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  List,
  ListOrdered,
  Quote,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Link2,
  Unlink,
  Minus,
  Undo2,
  Redo2,
  Heading2,
  Heading3,
  Pilcrow,
  RemoveFormatting,
  Braces,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { MAIL_VARIABLES } from '@/lib/mail';

const HEIGHT_KEY = 'afc-mail-editor-height';
const DEFAULT_HEIGHT = 320;
const MIN_HEIGHT = 180;
const maxHeight = () => Math.max(MIN_HEIGHT, Math.round(window.innerHeight * 0.85));
const clampHeight = (h: number) => Math.min(maxHeight(), Math.max(MIN_HEIGHT, Math.round(h)));

function loadHeight(): number {
  try {
    const saved = Number(localStorage.getItem(HEIGHT_KEY));
    return Number.isFinite(saved) && saved > 0 ? clampHeight(saved) : DEFAULT_HEIGHT;
  } catch {
    return DEFAULT_HEIGHT;
  }
}

function saveHeight(h: number) {
  try {
    localStorage.setItem(HEIGHT_KEY, String(h));
  } catch {
    /* niet erg */
  }
}

type Props = {
  /** Initiële HTML. Wijzig `resetKey` om de editor opnieuw te vullen (bv. sjabloon kiezen). */
  value: string;
  resetKey?: string | number;
  onChange: (html: string) => void;
  placeholder?: string;
};

export function RichTextEditor({ value, resetKey, onChange, placeholder }: Props) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
        code: false,
        codeBlock: false,
        link: {
          openOnClick: false,
          autolink: true,
          defaultProtocol: 'https',
          protocols: ['http', 'https', 'mailto'],
        },
      }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
    ],
    content: value,
    immediatelyRender: true,
    editorProps: {
      attributes: {
        class: 'mail-editor-content min-h-full px-5 py-4 outline-none',
        'aria-label': 'Bericht',
      },
    },
    onUpdate: ({ editor }) => onChange(editor.isEmpty ? '' : editor.getHTML()),
  });

  // Inhoud vervangen wanneer de ouder een nieuw sjabloon/concept laadt.
  useEffect(() => {
    if (editor && resetKey !== undefined) {
      editor.commands.setContent(value, { emitUpdate: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, resetKey]);

  // Reactief, zodat de placeholder ook verdwijnt na setContent (sjabloon laden).
  const isEmpty = useEditorState({ editor, selector: ({ editor: e }) => e?.isEmpty ?? true });

  // ── Hoogte van het tekstvak (sleepbaar rechtsonder, onthouden per browser) ──
  const [height, setHeight] = useState(loadHeight);
  const drag = useRef<{ startY: number; startH: number } | null>(null);

  function onHandleDown(e: PointerEvent<HTMLButtonElement>) {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { startY: e.clientY, startH: height };
  }
  function onHandleMove(e: PointerEvent<HTMLButtonElement>) {
    if (!drag.current) return;
    setHeight(clampHeight(drag.current.startH + e.clientY - drag.current.startY));
  }
  function onHandleUp(e: PointerEvent<HTMLButtonElement>) {
    if (!drag.current) return;
    drag.current = null;
    e.currentTarget.releasePointerCapture(e.pointerId);
    saveHeight(height);
  }
  function onHandleKey(e: KeyboardEvent<HTMLButtonElement>) {
    const step = e.shiftKey ? 120 : 40;
    let next: number | null = null;
    if (e.key === 'ArrowDown') next = height + step;
    if (e.key === 'ArrowUp') next = height - step;
    if (next === null) return;
    e.preventDefault();
    const h = clampHeight(next);
    setHeight(h);
    saveHeight(h);
  }
  function resetHeight() {
    setHeight(DEFAULT_HEIGHT);
    saveHeight(DEFAULT_HEIGHT);
  }

  if (!editor) return null;

  return (
    <div className="mail-editor rounded-xl border border-slate-200 bg-white focus-within:border-[#ed6425] focus-within:ring-2 focus-within:ring-[#ed6425]/15">
      <Toolbar editor={editor} />
      <div className="relative">
        <div
          className="overflow-y-auto rounded-b-xl"
          style={{ height }}
          onClick={(e) => {
            if (e.target === e.currentTarget) editor.commands.focus('end');
          }}
        >
          {isEmpty && placeholder && (
            <p className="pointer-events-none absolute left-5 top-4 text-sm text-slate-400">
              {placeholder}
            </p>
          )}
          <EditorContent editor={editor} className="h-full" />
        </div>
        <button
          type="button"
          aria-label="Tekstvak groter of kleiner maken (sleep, of pijltjes omhoog/omlaag)"
          title="Sleep om groter/kleiner te maken · dubbelklik om te herstellen"
          onPointerDown={onHandleDown}
          onPointerMove={onHandleMove}
          onPointerUp={onHandleUp}
          onPointerCancel={onHandleUp}
          onKeyDown={onHandleKey}
          onDoubleClick={resetHeight}
          className="absolute bottom-0.5 right-0.5 flex h-5 w-5 cursor-ns-resize touch-none items-end justify-end rounded-br-[10px] p-1 text-slate-400 hover:text-[#ed6425] focus-visible:text-[#ed6425] focus-visible:outline-none"
        >
          <svg viewBox="0 0 10 10" className="h-2.5 w-2.5" aria-hidden="true">
            <path d="M9 1 1 9M9 5 5 9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" fill="none" />
          </svg>
        </button>
      </div>
    </div>
  );
}

// ─── Toolbar ──────────────────────────────────────────────────────────────────

function Toolbar({ editor }: { editor: Editor }) {
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      underline: e.isActive('underline'),
      strike: e.isActive('strike'),
      h2: e.isActive('heading', { level: 2 }),
      h3: e.isActive('heading', { level: 3 }),
      paragraph: e.isActive('paragraph'),
      bullet: e.isActive('bulletList'),
      ordered: e.isActive('orderedList'),
      quote: e.isActive('blockquote'),
      link: e.isActive('link'),
      left: e.isActive({ textAlign: 'left' }),
      center: e.isActive({ textAlign: 'center' }),
      right: e.isActive({ textAlign: 'right' }),
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
    }),
  });

  const [linkOpen, setLinkOpen] = useState(false);
  const [varsOpen, setVarsOpen] = useState(false);
  const chain = () => editor.chain().focus();

  return (
    <div className="flex flex-wrap items-center gap-0.5 rounded-t-xl border-b border-slate-200 bg-slate-50/80 px-2 py-1.5">
      <Tool label="Ongedaan maken" onClick={() => chain().undo().run()} disabled={!state.canUndo}>
        <Undo2 />
      </Tool>
      <Tool label="Opnieuw" onClick={() => chain().redo().run()} disabled={!state.canRedo}>
        <Redo2 />
      </Tool>
      <Divider />
      <Tool label="Gewone tekst" active={state.paragraph} onClick={() => chain().setParagraph().run()}>
        <Pilcrow />
      </Tool>
      <Tool label="Titel" active={state.h2} onClick={() => chain().toggleHeading({ level: 2 }).run()}>
        <Heading2 />
      </Tool>
      <Tool label="Subtitel" active={state.h3} onClick={() => chain().toggleHeading({ level: 3 }).run()}>
        <Heading3 />
      </Tool>
      <Divider />
      <Tool label="Vet (Ctrl+B)" active={state.bold} onClick={() => chain().toggleBold().run()}>
        <Bold />
      </Tool>
      <Tool label="Cursief (Ctrl+I)" active={state.italic} onClick={() => chain().toggleItalic().run()}>
        <Italic />
      </Tool>
      <Tool label="Onderlijnd (Ctrl+U)" active={state.underline} onClick={() => chain().toggleUnderline().run()}>
        <Underline />
      </Tool>
      <Tool label="Doorstreept" active={state.strike} onClick={() => chain().toggleStrike().run()}>
        <Strikethrough />
      </Tool>
      <Divider />
      <Tool label="Opsomming" active={state.bullet} onClick={() => chain().toggleBulletList().run()}>
        <List />
      </Tool>
      <Tool label="Genummerde lijst" active={state.ordered} onClick={() => chain().toggleOrderedList().run()}>
        <ListOrdered />
      </Tool>
      <Tool label="Citaat / kader" active={state.quote} onClick={() => chain().toggleBlockquote().run()}>
        <Quote />
      </Tool>
      <Divider />
      <Tool label="Links uitlijnen" active={state.left} onClick={() => chain().setTextAlign('left').run()}>
        <AlignLeft />
      </Tool>
      <Tool label="Centreren" active={state.center} onClick={() => chain().setTextAlign('center').run()}>
        <AlignCenter />
      </Tool>
      <Tool label="Rechts uitlijnen" active={state.right} onClick={() => chain().setTextAlign('right').run()}>
        <AlignRight />
      </Tool>
      <Divider />
      <Tool label="Link toevoegen" active={state.link} onClick={() => setLinkOpen(true)}>
        <Link2 />
      </Tool>
      {state.link && (
        <Tool label="Link verwijderen" onClick={() => chain().extendMarkRange('link').unsetLink().run()}>
          <Unlink />
        </Tool>
      )}
      <Tool label="Scheidingslijn" onClick={() => chain().setHorizontalRule().run()}>
        <Minus />
      </Tool>
      <Tool label="Opmaak wissen" onClick={() => chain().unsetAllMarks().clearNodes().run()}>
        <RemoveFormatting />
      </Tool>
      <Divider />
      <div className="relative">
        <button
          type="button"
          onClick={() => setVarsOpen((v) => !v)}
          className="flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold text-[#041c3a] hover:bg-white"
          title="Persoonlijke gegevens invoegen"
        >
          <Braces className="h-3.5 w-3.5 text-[#ed6425]" /> Naam e.d. invoegen
        </button>
        {varsOpen && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setVarsOpen(false)} />
            <div className="absolute left-0 top-9 z-50 w-64 rounded-lg border border-slate-200 bg-white p-1 shadow-lg">
              {MAIL_VARIABLES.map((v) => (
                <button
                  key={v.key}
                  type="button"
                  className="flex w-full flex-col items-start rounded-md px-3 py-2 text-left hover:bg-slate-50"
                  onClick={() => {
                    chain().insertContent(`{{${v.key}}}`).run();
                    setVarsOpen(false);
                  }}
                >
                  <span className="text-sm font-medium text-[#041c3a]">{v.label}</span>
                  <span className="text-[11px] text-slate-400">bv. {v.example}</span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      <LinkDialog editor={editor} open={linkOpen} onClose={() => setLinkOpen(false)} />
    </div>
  );
}

function Tool({
  label,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cn(
        'flex h-8 w-8 items-center justify-center rounded-md text-slate-600 transition-colors [&_svg]:h-4 [&_svg]:w-4',
        'hover:bg-white hover:text-[#041c3a] disabled:pointer-events-none disabled:opacity-35',
        active && 'bg-[#041c3a] text-white hover:bg-[#041c3a] hover:text-white',
      )}
    >
      {children}
    </button>
  );
}

function Divider() {
  return <span className="mx-1 h-5 w-px bg-slate-200" />;
}

function LinkDialog({ editor, open, onClose }: { editor: Editor; open: boolean; onClose: () => void }) {
  const [url, setUrl] = useState('');
  const [text, setText] = useState('');
  const [hasSelection, setHasSelection] = useState(false);

  useEffect(() => {
    if (!open) return;
    const { from, to, empty } = editor.state.selection;
    setUrl((editor.getAttributes('link').href as string | undefined) ?? '');
    setText(empty ? '' : editor.state.doc.textBetween(from, to, ' '));
    setHasSelection(!empty);
  }, [open, editor]);

  function apply() {
    const href = url.trim();
    if (!href) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
      onClose();
      return;
    }
    const normalized = /^(https?:|mailto:)/i.test(href)
      ? href
      : href.includes('@') && !href.includes('/')
        ? `mailto:${href}`
        : `https://${href}`;

    if (hasSelection || editor.isActive('link')) {
      editor.chain().focus().extendMarkRange('link').setLink({ href: normalized }).run();
    } else {
      editor
        .chain()
        .focus()
        .insertContent({
          type: 'text',
          text: text.trim() || href,
          marks: [{ type: 'link', attrs: { href: normalized } }],
        })
        .insertContent(' ')
        .run();
    }
    onClose();
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-[#041c3a]">Link toevoegen</DialogTitle>
          <DialogDescription>
            Plak een webadres (bv. www.afcgent.be) of een e-mailadres.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label htmlFor="link-url">Adres</Label>
            <Input
              id="link-url"
              autoFocus
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), apply())}
              placeholder="https://www.afcgent.be"
            />
          </div>
          {!hasSelection && !editor.isActive('link') && (
            <div className="space-y-1.5">
              <Label htmlFor="link-text">Tekst die je ziet</Label>
              <Input
                id="link-text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), apply())}
                placeholder="Klik hier"
              />
            </div>
          )}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Annuleren
          </Button>
          <Button type="button" onClick={apply} className="bg-[#041c3a] text-white hover:bg-[#041c3a]/90">
            Opslaan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
