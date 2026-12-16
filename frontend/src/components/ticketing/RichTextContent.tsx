import { useMemo } from 'react';
import { isEmptyRichHtml, sanitizeRichHtml } from '@/lib/richText';
import { cn } from '@/lib/utils';

interface RichTextContentProps {
  content: string | null | undefined;
  fallback?: string;
  className?: string;
}

export function RichTextContent({ content, fallback, className }: RichTextContentProps) {
  const safeHtml = useMemo(() => {
    const source = !isEmptyRichHtml(content) ? content : fallback;
    return sanitizeRichHtml(source);
  }, [content, fallback]);

  if (!safeHtml) return null;

  return (
    <div
      className={cn('ticket-richtext', className)}
      dangerouslySetInnerHTML={{ __html: safeHtml }}
    />
  );
}
