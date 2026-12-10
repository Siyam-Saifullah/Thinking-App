import type { BranchType, ThoughtNode } from '../types';

export function buildExternalChatPrompt(
  question: string,
  branchType: BranchType,
  quoteText: string,
  lineage: ThoughtNode[],
): string {
  const cleanQuestion = question.trim();
  const cleanQuote = quoteText.trim();

  if (lineage.length === 0) {
    return cleanQuestion;
  }

  const lines: string[] = [];

  if (lineage.length > 1) {
    lines.push('Context from my earlier thinking thread:');
    const ancestors = lineage.slice(0, -1).slice(-4);
    ancestors.forEach((turn, idx) => {
      const compactAnswer = turn.answer.replace(/\s+/g, ' ').trim().slice(0, 320);
      lines.push(`${idx + 1}. Q: ${turn.question}`);
      if (compactAnswer) {
        lines.push(`   Summary: ${compactAnswer}${turn.answer.length > 320 ? '...' : ''}`);
      }
    });
    lines.push('');
  }

  const immediateParent = lineage[lineage.length - 1];
  lines.push(`Previous question: ${immediateParent.question}`);
  if (immediateParent.answer.trim()) {
    const parentAnswer = immediateParent.answer.trim().slice(0, 2400);
    lines.push(
      `Previous answer:\n${parentAnswer}${immediateParent.answer.length > 2400 ? '\n...' : ''}`,
    );
  }
  lines.push('');

  if (branchType === 'excerpt' && cleanQuote) {
    lines.push(`Focus specifically on this excerpt from the previous answer:\n> "${cleanQuote}"`);
    lines.push('');
  }

  lines.push(`Follow-up question: ${cleanQuestion}`);
  return lines.join('\n');
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    textarea.remove();
    return ok;
  } catch {
    return false;
  }
}
