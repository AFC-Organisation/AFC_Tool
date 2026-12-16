import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import TextAlign from '@tiptap/extension-text-align';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Braces,
  ChevronDown,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  RemoveFormatting,
  Strikethrough,
  Underline,
  Undo2,
  Unlink,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { MAIL_VARIABLES } from '@/lib/mail';

const DEFAULT_HEIGHT_KEY = 'afc-mail-editor-height';
const DEFAULT_HEIGHT = 320;
const MIN_HEIGHT = 110;
const maxHeight = () => Math.max(MIN_HEIGHT, Math.round(window.innerHeight * 0.85));
const clampHeight = (h: number) => Math.min(maxHeight(), Math.max(MIN_HEIGHT, Math.round(h)));

function loadHeight(storageKey: string, fallback: number): number {
  try {
    const saved = Number(localStorage.getItem(storageKey));
    return Number.isFinite(saved) && saved > 0 ? clampHeight(saved) : clampHeight(fallback);
  } catch {
    return clampHeight(fallback);
  }
}

function saveHeight(storageKey: string, h: number) {
  try {
    localStorage.setItem(storageKey, String(h));
  } catch {
    /* ignore */
  }
}

type Props = {
  /** Initiële HTML. Wijzig `resetKey` om de editor opnieuw te vullen (bv. sjabloon kiezen). */
  value: string;
  resetKey?: string | number;
  onChange: (html: string) => void;
  placeholder?: string;
  /** Toont de Variabele-dropdown en hint in de statusbalk (standaard true voor Mailing). */
  showVariables?: boolean;
  /** Compacte toolbar (zonder koppen/uitlijning/citaat/lijn), bv. voor een korte intro. */
  compact?: boolean;
  /** Standaardhoogte in px (standaard 320). */
  defaultHeight?: number;
  /** LocalStorage-key om gebruikershoogte apart te onthouden. */
  heightStorageKey?: string;
  /** Aria-label voor het tekstvak. */
  ariaLabel?: string;
};

export function RichTextEditor({
  value,
  resetKey,
  onChange,
  placeholder,
  showVariables = true,
  compact = false,
  defaultHeight = DEFAULT_HEIGHT,
  heightStorageKey = DEFAULT_HEIGHT_KEY,
  ariaLabel = 'Bericht',
}: Props) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: compact ? false : { levels: [2, 3] },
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
        class: 'mail-editor-content min-h-full px-4 py-3.5 outline-none',
        'aria-label': ariaLabel,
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

  // Reactief, zodat placeholder en woordenteller updaten na elke wijziging of setContent.
  const editorMeta = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const text = e?.getText().trim() ?? '';
      const words = text ? text.split(/\s+/).length : 0;
      return { isEmpty: e?.isEmpty ?? true, words };
    },
  });

  // ── Hoogte van het tekstvak (sleepbaar rechtsonder, onthouden per browser) ──
  const [height, setHeight] = useState(() => loadHeight(heightStorageKey, defaultHeight));
  const heightRef = useRef(height);
  const drag = useRef<{ startY: number; startH: number } | null>(null);

  function updateHeight(next: number) {
    const clamped = clampHeight(next);
    heightRef.current = clamped;
    setHeight(clamped);
    return clamped;
  }

  function onHandleDown(e: PointerEvent<HTMLButtonElement>) {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { startY: e.clientY, startH: heightRef.current };
  }
  function onHandleMove(e: PointerEvent<HTMLButtonElement>) {
    if (!drag.current) return;
    updateHeight(drag.current.startH + e.clientY - drag.current.startY);
  }
  function onHandleUp(e: PointerEvent<HTMLButtonElement>) {
    if (!drag.current) return;
    drag.current = null;
    e.currentTarget.releasePointerCapture(e.pointerId);
    saveHeight(heightStorageKey, heightRef.current);
  }
  function onHandleKey(e: KeyboardEvent<HTMLButtonElement>) {
    const step = e.shiftKey ? 120 : 40;
    let next: number | null = null;
    if (e.key === 'ArrowDown') next = heightRef.current + step;
    if (e.key === 'ArrowUp') next = heightRef.current - step;
    if (next === null) return;
    e.preventDefault();
    saveHeight(heightStorageKey, updateHeight(next));
  }
  function resetHeight() {
    saveHeight(heightStorageKey, updateHeight(defaultHeight));
  }

  if (!editor) return null;

  return (
    <div className="mail-editor overflow-hidden rounded-lg border border-slate-200 bg-white transition-shadow focus-within:border-[#041c3a]/40 focus-within:ring-2 focus-within:ring-[#041c3a]/10">
      <Toolbar editor={editor} showVariables={showVariables} compact={compact} />

      <div className="relative">
        <div
          className="overflow-y-auto"
          style={{ height }}
          onClick={(e) => {
            if (e.target === e.currentTarget) editor.commands.focus('end');
          }}
        >
          {editorMeta.isEmpty && placeholder && (
            <p className="pointer-events-none select-none absolute left-4 top-3.5 text-sm text-slate-400">
              {placeholder}
            </p>
          )}
          <EditorContent editor={editor} className="h-full" />
        </div>
      </div>

      {/* Subtiele statusbalk + resize-handvat */}
      <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/60 px-3.5 py-1.5 text-[11px] text-slate-400">
        <span className="tabular-nums">
          {editorMeta.words} {editorMeta.words === 1 ? 'woord' : 'woorden'}
        </span>
        <div className="flex items-center gap-2">
          {showVariables && (
            <span className="hidden sm:inline">
              Gebruik <code className="font-mono text-[10px] text-slate-500">{'{{variabelen}}'}</code> om te personaliseren
            </span>
          )}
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
            className="flex h-5 w-5 cursor-ns-resize touch-none items-center justify-center rounded text-slate-400 transition-colors hover:text-[#041c3a] focus-visible:text-[#ed6425] focus-visible:outline-none"
          >
            <svg viewBox="0 0 10 10" className="h-2.5 w-2.5" aria-hidden="true">
              <path d="M9 1 1 9M9 5 5 9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" fill="none" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Toolbar ──────────────────────────────────────────────────────────────────

function Toolbar({
  editor,
  showVariables,
  compact,
}: {
  editor: Editor;
  showVariables: boolean;
  compact: boolean;
}) {
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      underline: e.isActive('underline'),
      strike: e.isActive('strike'),
      h2: e.isActive('heading', { level: 2 }),
      h3: e.isActive('heading', { level: 3 }),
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
  const chain = () => editor.chain().focus();

  const currentBlockLabel = state.h2 ? 'Titel' : state.h3 ? 'Subtitel' : 'Tekst';

  return (
    <div className="flex flex-wrap items-center gap-0.5 border-b border-slate-200/80 bg-slate-50/70 px-2 py-1.5">
      <Tool label="Ongedaan maken (Ctrl+Z)" onClick={() => chain().undo().run()} disabled={!state.canUndo}>
        <Undo2 />
      </Tool>
      <Tool label="Opnieuw (Ctrl+Y)" onClick={() => chain().redo().run()} disabled={!state.canRedo}>
        <Redo2 />
      </Tool>

      <Divider />

      {/* Tekststijl dropdown */}
      {!compact && (
        <>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                className="flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-200/60 hover:text-[#041c3a] focus-visible:outline-none"
                title="Tekststijl"
              >
                <span className="min-w-[44px] text-left">{currentBlockLabel}</span>
                <ChevronDown className="h-3 w-3 text-slate-400" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="w-44 border-slate-200"
              onCloseAutoFocus={(e) => e.preventDefault()}
            >
              <DropdownMenuItem
                onSelect={() => chain().setParagraph().run()}
                className={cn('cursor-pointer', !state.h2 && !state.h3 && 'bg-slate-100 font-medium text-[#041c3a]')}
              >
                <span className="text-sm">Normale tekst</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => chain().toggleHeading({ level: 2 }).run()}
                className={cn('cursor-pointer', state.h2 && 'bg-slate-100 text-[#041c3a]')}
              >
                <span className="text-base font-bold text-[#041c3a]">Titel</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => chain().toggleHeading({ level: 3 }).run()}
                className={cn('cursor-pointer', state.h3 && 'bg-slate-100 text-[#041c3a]')}
              >
                <span className="text-sm font-bold text-[#041c3a]">Subtitel</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Divider />
        </>
      )}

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
      {!compact && (
        <Tool label="Citaat" active={state.quote} onClick={() => chain().toggleBlockquote().run()}>
          <Quote />
        </Tool>
      )}

      {!compact && (
        <>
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
        </>
      )}

      <Divider />

      <Tool label="Link toevoegen of bewerken" active={state.link} onClick={() => setLinkOpen(true)}>
        <Link2 />
      </Tool>
      {state.link && (
        <Tool label="Link verwijderen" onClick={() => chain().extendMarkRange('link').unsetLink().run()}>
          <Unlink />
        </Tool>
      )}
      {!compact && (
        <Tool label="Scheidingslijn" onClick={() => chain().setHorizontalRule().run()}>
          <Minus />
        </Tool>
      )}
      <Tool label="Opmaak wissen" onClick={() => chain().unsetAllMarks().clearNodes().run()}>
        <RemoveFormatting />
      </Tool>

      {/* Variabele invoegen (rechts uitgelijnd) */}
      {showVariables && (
        <div className="ml-auto flex items-center pl-1">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                className="flex h-7 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-[#041c3a] shadow-2xs transition-colors hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none"
                title="Dynamische variabele invoegen"
              >
                <Braces className="h-3.5 w-3.5 text-[#ed6425]" />
                <span>Variabele</span>
                <ChevronDown className="h-3 w-3 text-slate-400" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="w-72 border-slate-200 p-1"
              onCloseAutoFocus={(e) => e.preventDefault()}
            >
              <DropdownMenuLabel className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Variabele invoegen
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              {MAIL_VARIABLES.map((v) => (
                <DropdownMenuItem
                  key={v.key}
                  onSelect={() => chain().insertContent(`{{${v.key}}}`).run()}
                  className="flex cursor-pointer flex-col items-start gap-0.5 rounded-md px-2 py-1.5"
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#041c3a]">{v.label}</span>
                    <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                      {`{{${v.key}}}`}
                    </code>
                  </div>
                  <span className="text-[11px] text-slate-400">bv. {v.example}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}

      {linkOpen && <LinkDialog editor={editor} onClose={() => setLinkOpen(false)} />}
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
        'flex h-7 w-7 items-center justify-center rounded-md text-slate-600 transition-colors [&_svg]:h-3.5 [&_svg]:w-3.5',
        'hover:bg-slate-200/60 hover:text-[#041c3a] disabled:pointer-events-none disabled:opacity-35',
        active && 'bg-[#041c3a]/10 text-[#041c3a] hover:bg-[#041c3a]/15',
      )}
    >
      {children}
    </button>
  );
}

function Divider() {
  return <span className="mx-1 h-4 w-px bg-slate-200" aria-hidden="true" />;
}

function LinkDialog({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const initialSelection = editor.state.selection;
  const [url, setUrl] = useState(
    () => (editor.getAttributes('link').href as string | undefined) ?? '',
  );
  const [text, setText] = useState(() =>
    initialSelection.empty
      ? ''
      : editor.state.doc.textBetween(initialSelection.from, initialSelection.to, ' '),
  );
  const hasSelection = !initialSelection.empty;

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

  function removeLink() {
    editor.chain().focus().extendMarkRange('link').unsetLink().run();
    onClose();
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-md border-slate-200">
        <DialogHeader>
          <DialogTitle className="text-[#041c3a]">
            {editor.isActive('link') ? 'Link bewerken' : 'Link toevoegen'}
          </DialogTitle>
          <DialogDescription>
            Voer een webadres (bv. www.afcgent.be) of e-mailadres in.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-1">
          <div className="space-y-1.5">
            <Label htmlFor="link-url">URL of e-mailadres</Label>
            <Input
              id="link-url"
              autoFocus
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), apply())}
              placeholder="https://www.afcgent.be"
              className="h-9 border-slate-200"
            />
          </div>
          {!hasSelection && !editor.isActive('link') && (
            <div className="space-y-1.5">
              <Label htmlFor="link-text">Weergavetekst</Label>
              <Input
                id="link-text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), apply())}
                placeholder="bv. Bekijk het programma"
                className="h-9 border-slate-200"
              />
            </div>
          )}
        </div>
        <DialogFooter className="sm:justify-between">
          <div>
            {editor.isActive('link') && (
              <Button
                type="button"
                variant="ghost"
                onClick={removeLink}
                className="text-red-600 hover:bg-red-50 hover:text-red-700"
              >
                Verwijderen
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Annuleren
            </Button>
            <Button type="button" onClick={apply} className="bg-[#041c3a] text-white hover:bg-[#041c3a]/90">
              Opslaan
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
