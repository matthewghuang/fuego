import type * as MonacoApi from 'monaco-editor';

export interface CodeAgeRange {
  fromAge: number;
  toAge?: number;
}

/**
 * Extracts an age or age-range from a script line (e.g. `fromAge: 32, toAge: 52`,
 * `atAge: 52`, `sim.age >= 28 && sim.age < 52`) for Code <-> Chart highlighting.
 */
export function extractAgeRangeFromLine(lineText: string): CodeAgeRange | null {
  if (!lineText) return null;
  const fromMatch = /\bfromAge\s*:\s*(\d+(?:\.\d+)?)/.exec(lineText);
  const toMatch = /\btoAge\s*:\s*(\d+(?:\.\d+)?)/.exec(lineText);
  if (fromMatch) {
    return {
      fromAge: Number(fromMatch[1]),
      ...(toMatch ? { toAge: Number(toMatch[1]) } : {}),
    };
  }
  const atMatch = /\batAge\s*:\s*(\d+(?:\.\d+)?)/.exec(lineText);
  if (atMatch) {
    const age = Number(atMatch[1]);
    return { fromAge: age, toAge: age };
  }
  const geMatch = /\bsim\.age\s*(?:>=|>|===|==)\s*(\d+(?:\.\d+)?)/.exec(lineText);
  const ltMatch = /\bsim\.age\s*(?:<=|<)\s*(\d+(?:\.\d+)?)/.exec(lineText);
  if (geMatch) {
    return {
      fromAge: Number(geMatch[1]),
      ...(ltMatch ? { toAge: Number(ltMatch[1]) } : { toAge: Number(geMatch[1]) }),
    };
  }
  return null;
}

export function registerFireCodeActions(monaco: typeof MonacoApi): void {
  monaco.languages.registerCodeActionProvider('javascript', {
    provideCodeActions(model, range, context) {
      const actions: MonacoApi.languages.CodeAction[] = [];
      const text = model.getValue();
      const lines = text.split(/\r?\n/);

      // 1. Quick-fixes for fuego-lint markers
      for (const marker of context.markers) {
        if (marker.message.includes('Monte Carlo state leak risk:')) {
          const varMatch = /"([A-Za-z_$][\w$]*)"/.exec(marker.message);
          if (varMatch) {
            const varName = varMatch[1];
            const declLine = lines[marker.startLineNumber - 1] ?? '';
            const initValMatch = new RegExp(`let\\s+${varName}\\s*=\\s*([^;]+);?`).exec(declLine);
            const initExpr = initValMatch ? initValMatch[1].trim() : 'false';

            const onInitIdx = lines.findIndex((l) => /function\s+onInit\s*\(/.test(l));
            if (onInitIdx >= 0) {
              const lineContent = lines[onInitIdx];
              const insertLine = onInitIdx + 1;
              const insertCol = lineContent.length + 1;
              actions.push({
                title: `Reset "${varName}" inside onInit()`,
                kind: 'quickfix',
                diagnostics: [marker],
                isPreferred: true,
                edit: {
                  edits: [
                    {
                      resource: model.uri,
                      versionId: model.getVersionId(),
                      textEdit: {
                        range: new monaco.Range(insertLine, insertCol, insertLine, insertCol),
                        text: `\n  ${varName} = ${initExpr};`,
                      },
                    },
                  ],
                },
              });
            }
          }
        }

        if (marker.message.includes('payDebt() is called without { nominal: true }')) {
          const lineNum = marker.startLineNumber;
          const lineText = lines[lineNum - 1] ?? '';
          const closeParenIdx = lineText.lastIndexOf(')');
          if (closeParenIdx > 0) {
            actions.push({
              title: 'Add { nominal: true } to actions.payDebt()',
              kind: 'quickfix',
              diagnostics: [marker],
              isPreferred: true,
              edit: {
                edits: [
                  {
                    resource: model.uri,
                    versionId: model.getVersionId(),
                    textEdit: {
                      range: new monaco.Range(lineNum, closeParenIdx + 1, lineNum, closeParenIdx + 1),
                      text: ', { nominal: true }',
                    },
                  },
                ],
              },
            });
          }
        }
      }

      // 2. Refactor: Promote numeric literal at cursor to interactive Control slider
      const lineNum = range.startLineNumber;
      const lineText = lines[lineNum - 1] ?? '';
      const word = model.getWordAtPosition(range.getStartPosition());
      if (word && /^\d+(?:\.\d+)?$/.test(word.word) && !/params\s*:|id\s*:/.test(lineText)) {
        const numVal = Number(word.word);
        const paramId = `param_${lineNum}_${word.word.replace('.', '_')}`;
        const isPercent = numVal > 0 && numVal < 1;
        const type = isPercent ? 'percent' : numVal >= 1000 ? 'currency' : 'number';
        const min = isPercent ? 0 : 0;
        const max = isPercent ? 1 : Math.max(100, Math.round(numVal * 2));
        const step = isPercent ? 0.005 : numVal >= 1000 ? 1000 : 1;

        const paramsIdx = lines.findIndex((l) => /\bparams\s*:\s*\[/.test(l));
        if (paramsIdx >= 0) {
          const pLine = lines[paramsIdx];
          const bracketCol = pLine.indexOf('[') + 2;
          const entry = `\n    { id: "${paramId}", type: "${type}", label: "${paramId}", default: ${numVal}, min: ${min}, max: ${max}, step: ${step} },`;
          actions.push({
            title: `Promote ${word.word} to interactive Control (${paramId})`,
            kind: 'refactor',
            edit: {
              edits: [
                {
                  resource: model.uri,
                  versionId: model.getVersionId(),
                  textEdit: {
                    range: new monaco.Range(lineNum, word.startColumn, lineNum, word.endColumn),
                    text: `sim.params.${paramId}`,
                  },
                },
                {
                  resource: model.uri,
                  versionId: model.getVersionId(),
                  textEdit: {
                    range: new monaco.Range(paramsIdx + 1, bracketCol, paramsIdx + 1, bracketCol),
                    text: entry,
                  },
                },
              ],
            },
          });
        }
      }

      return { actions, dispose: () => {} };
    },
  });
}
