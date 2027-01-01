export type LintSeverity = 'warning' | 'info';

export interface ScriptLintIssue {
  id: string;
  severity: LintSeverity;
  line: number;
  column: number;
  endColumn: number;
  message: string;
  suggestion?: string;
}

function findBlockRange(lines: string[], fnName: string): { start: number; end: number } | null {
  const fnRegex = new RegExp(`(?:function\\s+${fnName}\\b|\\b${fnName}\\s*=\\s*(?:function|\\())`);
  let start = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (fnRegex.test(lines[i])) {
      start = i;
      break;
    }
  }
  if (start === -1) return null;

  let depth = 0;
  let seenOpen = false;
  for (let i = start; i < lines.length; i += 1) {
    const line = lines[i];
    for (let j = 0; j < line.length; j += 1) {
      if (line[j] === '{') {
        depth += 1;
        seenOpen = true;
      } else if (line[j] === '}') {
        depth -= 1;
        if (seenOpen && depth <= 0) {
          return { start, end: i };
        }
      }
    }
  }
  return { start, end: lines.length - 1 };
}

export function lintFireScript(code: string): ScriptLintIssue[] {
  const issues: ScriptLintIssue[] = [];
  if (!code || !code.trim()) return issues;

  const lines = code.split(/\r?\n/);

  // 1. Detect top-level `let` variables mutated in step hooks without being reset in `onInit`
  const onInitRange = findBlockRange(lines, 'onInit');
  const onInitText = onInitRange
    ? lines.slice(onInitRange.start, onInitRange.end + 1).join('\n')
    : '';

  const stepHookNames = ['onYearStart', 'onMonthStart', 'onYearEnd', 'onMonthEnd'];
  const stepHookRanges = stepHookNames
    .map((name) => findBlockRange(lines, name))
    .filter((r): r is { start: number; end: number } => r !== null);
  const stepHooksText = stepHookRanges
    .map((r) => lines.slice(r.start, r.end + 1).join('\n'))
    .join('\n');

  let braceDepth = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (braceDepth === 0 && !trimmed.startsWith('//') && !trimmed.startsWith('*')) {
      const letMatch = /^\s*let\s+([A-Za-z_$][\w$]*)\s*=/.exec(line);
      if (letMatch) {
        const varName = letMatch[1];
        const mutatedInStep = new RegExp(`\\b${varName}\\s*(?:=(?!=)|\\+=|-=|\\+\\+|--)`).test(
          stepHooksText,
        );
        const resetInInit = new RegExp(`\\b${varName}\\s*=`).test(onInitText);
        if (mutatedInStep && !resetInInit) {
          const col = line.indexOf(varName) + 1;
          issues.push({
            id: `mc-leak-${varName}`,
            severity: 'warning',
            line: i + 1,
            column: col,
            endColumn: col + varName.length,
            message: `Monte Carlo state leak risk: "${varName}" is mutated in step hooks but not reset in onInit().`,
            suggestion: `Reset ${varName} inside onInit() or replace it with actions.once("${varName}", ...).`,
          });
        }
      }
    }
    for (let j = 0; j < line.length; j += 1) {
      if (line[j] === '{') braceDepth += 1;
      else if (line[j] === '}') braceDepth = Math.max(0, braceDepth - 1);
    }
  }

  // 2. Nominal debt paid without { nominal: true } or inflationFactor
  const hasNominalDebt = /\bnominal\s*:\s*true\b/.test(code);
  if (hasNominalDebt) {
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (/\bactions\.payDebt\s*\(/.test(line)) {
        const windowText = lines.slice(Math.max(0, i - 3), Math.min(lines.length, i + 2)).join('\n');
        const handlesNominal =
          /\bnominal\s*:\s*true\b/.test(windowText) || /inflationFactor\s*\(/.test(windowText);
        if (!handlesNominal) {
          const col = line.indexOf('actions.payDebt') + 1;
          issues.push({
            id: `nominal-paydebt-${i + 1}`,
            severity: 'info',
            line: i + 1,
            column: col,
            endColumn: col + 'actions.payDebt'.length,
            message: `Script has a nominal debt, but payDebt() is called without { nominal: true } or inflationFactor().`,
            suggestion: `Pass { nominal: true } as the 4th argument to actions.payDebt() if the payment is in fixed nominal dollars.`,
          });
        }
      }
    }
  }

  // 3. Unused config.params
  const paramIdRegex = /\{\s*id\s*:\s*['"]([A-Za-z0-9_$-]+)['"]\s*,\s*type\s*:/g;
  let paramMatch: RegExpExecArray | null;
  while ((paramMatch = paramIdRegex.exec(code)) !== null) {
    const paramId = paramMatch[1];
    const usedViaParam = new RegExp(`sim\\.param\\s*\\(\\s*['"]${paramId}['"]\\s*\\)`).test(code);
    const usedViaProxy = new RegExp(`(?:sim\\.params|params)\\.${paramId}\\b`).test(code);
    if (!usedViaParam && !usedViaProxy) {
      const prefix = code.slice(0, paramMatch.index);
      const lineNum = prefix.split(/\r?\n/).length;
      const lineText = lines[lineNum - 1] ?? '';
      const col = Math.max(1, lineText.indexOf(paramId) + 1);
      issues.push({
        id: `unused-param-${paramId}`,
        severity: 'info',
        line: lineNum,
        column: col,
        endColumn: col + paramId.length,
        message: `Control "${paramId}" is defined in config.params but never read via sim.param("${paramId}") or params.${paramId}.`,
      });
    }
  }

  return issues;
}
