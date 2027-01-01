import { coastBaristaFullCode } from './coastBaristaFull';
import { mexicoPropertyCode } from './mexicoProperty';
import { sabbaticalCode } from './sabbatical';
import { taxAwareFireCode } from './taxAwareFire';

export interface ScenarioPreset {
  id: string;
  name: string;
  description: string;
  tags: string[];
  code: string;
}

export const PRESETS: ScenarioPreset[] = [
  {
    id: 'coast-barista-full',
    name: 'Coast → Barista → Full FIRE',
    description:
      'Accumulate, trim income to coast, go barista part-time, then retire with a 10% drawdown guardrail.',
    tags: ['Coast FIRE', 'Barista', 'Guardrails'],
    code: coastBaristaFullCode,
  },
  {
    id: 'mexico-property',
    name: 'Mexico $300,000 CAD Property',
    description:
      'Buy an illiquid MXN property at 45 with closing costs, fideicomiso, a partial mortgage, and local expense buckets.',
    tags: ['Real Estate', 'Multi-Currency', 'Mortgage'],
    code: mexicoPropertyCode,
  },
  {
    id: 'sabbatical-student-loan',
    name: 'Sabbatical + 0% Student Loan',
    description:
      'Pause income for a one-year sabbatical funded from cash/taxable while servicing a deferred 0% student loan.',
    tags: ['Career Break', '0% Debt', 'Canadian'],
    code: sabbaticalCode,
  },
  {
    id: 'tax-aware-fire',
    name: 'Tax-Aware FIRE + Bond Tent',
    description:
      'Build a bond tent, then retire using withdrawOrdered across taxable, TFSA, and RRSP accounts with a rising equity glidepath.',
    tags: ['Tax Order', 'Bond Tent', 'Glidepath'],
    code: taxAwareFireCode,
  },
];

export const DEFAULT_PRESET_ID = PRESETS[0].id;
