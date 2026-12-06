'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Sparkles } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { askClaudeAction } from '@/app/actions/ticket-actions';

const QUICK = [
  'Go ahead with the fix you proposed.',
  'What is causing this? Explain simply.',
  'Write a short reply for the librarian with steps they can try.',
];

/**
 * Admin-only chat with the Claude cloud task about one ticket. Messages are internal
 * notes (librarians never see them). Claude works in the cloud and opens a pull request
 * for code changes; nothing goes live until the owner merges and deploys.
 */
export function AskClaudePanel({ ticketId, onSent }: { ticketId: string; onSent: (message: any) => void }) {
  const router = useRouter();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [waitingUntil, setWaitingUntil] = useState(0);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  // While Claude works, refresh the thread every 10 s for up to 6 minutes.
  useEffect(() => {
    if (!waitingUntil) return;
    timer.current = setInterval(() => {
      if (Date.now() > waitingUntil) {
        setWaitingUntil(0);
        return;
      }
      router.refresh();
    }, 10_000);
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, [waitingUntil, router]);

  const send = async (message: string, deploy = false) => {
    const m = message.trim();
    if (!m || sending) return;
    setSending(true);
    try {
      const res = await askClaudeAction(ticketId, m, { deploy });
      if (res.success) {
        onSent(res.message);
        setText('');
        setWaitingUntil(Date.now() + (deploy || /^deploy\b/i.test(m) ? 15 : 6) * 60_000);
        toast.success('Sent to Claude. The reply shows up here in a few minutes.');
      } else {
        toast.error(res.error);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Could not reach Claude.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="p-3 sm:p-4 border-t border-violet-500/30 bg-violet-500/5 space-y-2">
      <div className="flex items-center gap-2 text-xs font-semibold text-violet-600">
        <Sparkles className="w-3.5 h-3.5" />
        Ask Claude
        <span className="font-normal text-muted-foreground">
          Only admins see this. Code changes come back as a pull request. &quot;Deploy it&quot; merges it and puts it live, then checks the site and rolls back if it breaks.
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          disabled={sending}
          onClick={() => {
            if (
              window.confirm(
                'Merge this ticket\'s pull request and put it live on www.focusx.in?\n\nClaude checks the site afterwards and rolls back if it breaks. High-risk changes need you to type "deploy HIGH RISK FX-<number>" instead.',
              )
            ) {
              void send('Deploy: merge the pull request for this ticket and put it live.', true);
            }
          }}
          className="text-xs px-2 py-1 rounded-full border border-emerald-600/40 text-emerald-700 hover:bg-emerald-600/10 disabled:opacity-50 font-semibold"
        >
          Deploy it
        </button>
        {QUICK.map((q) => (
          <button
            key={q}
            type="button"
            disabled={sending}
            onClick={() => void send(q)}
            className="text-xs px-2 py-1 rounded-full border border-violet-500/30 text-violet-700 hover:bg-violet-500/10 disabled:opacity-50"
          >
            {q}
          </button>
        ))}
      </div>
      <Textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void send(text);
          }
        }}
        placeholder="Tell Claude what to do, e.g. 'Fix it, but keep the old button too' (Ctrl + Enter to send)"
        rows={2}
        className="text-xs resize-none bg-background"
      />
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">
          {waitingUntil ? (
            <span className="inline-flex items-center gap-1.5">
              <Loader2 className="w-3 h-3 animate-spin" /> Claude is working. This page refreshes itself.
            </span>
          ) : null}
        </span>
        <Button size="sm" onClick={() => void send(text)} disabled={sending || !text.trim()} className="text-xs gap-1.5 bg-violet-600 hover:bg-violet-700">
          {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
          Send to Claude
        </Button>
      </div>
    </div>
  );
}
