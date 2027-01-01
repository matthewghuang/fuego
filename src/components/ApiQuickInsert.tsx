import { useMemo, useState } from 'react';
import { BookOpenIcon, PlusIcon, SearchIcon, XIcon } from './Icons';

interface ApiBlock {
  id: string;
  category: 'Building Blocks' | 'sim.*' | 'actions.*';
  title: string;
  summary: string;
  code: string;
}

const API_BLOCKS: ApiBlock[] = [
  {
    id: 'block-db-pension',
    category: 'Building Blocks',
    title: 'DB Pension Income (Age 61)',
    summary: 'Start an inflation-indexed defined benefit pension at age 61.',
    code: `// Start defined-benefit pension at age 61
if (sim.age === 61 && !sim.hasReachedMilestone("Pension Starts")) {
  actions.setIncome("db_pension", 32000, {
    active: false,
    taxable: true,
    inflationIndexed: true
  });
  actions.markMilestone("Pension Starts", { color: "#38bdf8" });
}`,
  },
  {
    id: 'block-property',
    category: 'Building Blocks',
    title: 'Real Estate Purchase + Mortgage',
    summary: 'Withdraw down payment, add illiquid property, add amortizing mortgage, swap rent for upkeep.',
    code: `// Purchase property at age 38
if (sim.age === 38 && !sim.hasReachedMilestone("Bought Home")) {
  actions.withdrawOrdered(["taxable", "tfsa"], 160000);
  actions.addAsset("home", 800000, 0.015, { liquid: false, currency: "CAD" });
  actions.addDebt("mortgage", 640000, 0.045, 25, {
    paymentType: "amortizing",
    nominal: true
  });
  actions.removeExpenseBucket("rent");
  actions.setExpenseBucket("home_upkeep", 10000);
  actions.markMilestone("Bought Home", { color: "#f59e0b" });
}`,
  },
  {
    id: 'block-zero-loan',
    category: 'Building Blocks',
    title: '0% Student Loan (in onInit)',
    summary: 'Register a deferred 0%-interest fixed-nominal student loan.',
    code: `actions.addDebt("student-loan", 35000, 0, 15, {
  currency: "CAD",
  paymentType: "deferred_zero_interest",
  minimumPayment: 0,
  nominal: true
});`,
  },
  {
    id: 'block-guardrail',
    category: 'Building Blocks',
    title: '10% Drawdown Spending Guardrail',
    summary: 'Trim discretionary spending when equities are down >15% from peak.',
    code: `const dd = sim.drawdown("equities");
const spendFactor = dd < -0.15 ? 0.9 : 1.0;
actions.setExpenseBucket("living", 60000 * spendFactor);`,
  },
  {
    id: 'block-withdraw-ordered',
    category: 'Building Blocks',
    title: 'Tax-Aware Ordered Withdrawal',
    summary: 'Draw sequentially across taxable, RRSP, and TFSA accounts.',
    code: `const need = Math.max(0, sim.expense() - sim.balance("chequing"));
if (need > 0) {
  actions.withdrawOrdered(["taxable", "rrsp", "tfsa"], need, {
    enforceAccessibleAge: true
  });
}`,
  },
  {
    id: 'sim-fire',
    category: 'sim.*',
    title: 'sim.coastFireNumber / baristaFireGap',
    summary: 'Compute Coast FIRE and Barista FIRE portfolio targets.',
    code: `const coastTarget = sim.coastFireNumber(60000, Math.max(0, 60 - sim.age), 0.05, 0.04);
const baristaTarget = sim.baristaFireGap(60000, 24000, 0.04);`,
  },
  {
    id: 'sim-param',
    category: 'sim.*',
    title: 'sim.param(id)',
    summary: 'Read a live value from a config.params UI control.',
    code: `const targetSpend = Number(sim.param("annualExpenses"));`,
  },
  {
    id: 'sim-balances',
    category: 'sim.*',
    title: 'sim.liquidNetWorth() / netWorth()',
    summary: 'Query liquid net worth, total net worth, or a specific account balance.',
    code: `const liquid = sim.liquidNetWorth();
const total = sim.netWorth();
const tfsa = sim.balance("tfsa");`,
  },
  {
    id: 'act-milestone',
    category: 'actions.*',
    title: 'actions.markMilestone(label)',
    summary: 'Pin a labeled vertical milestone marker on the Net Worth chart.',
    code: `actions.markMilestone("Coast FIRE", { color: "#2dd4bf" });`,
  },
  {
    id: 'act-transfer',
    category: 'actions.*',
    title: 'actions.transfer(from, to, amount)',
    summary: 'Sweep surplus cash from settlement account into TFSA/RRSP/taxable.',
    code: `const excess = sim.balance("chequing") - 10000;
if (excess > 0) actions.transfer("chequing", "tfsa", Math.min(excess, 7000));`,
  },
  {
    id: 'act-allocation',
    category: 'actions.*',
    title: 'actions.setAllocation(weights)',
    summary: 'Shift equity/bond mix dynamically (e.g., retirement bond tent).',
    code: `actions.setAllocation({ equities: 0.7, bonds: 0.3 });`,
  },
];

interface ApiQuickInsertProps {
  open: boolean;
  onClose: () => void;
  onInsert: (code: string) => void;
}

export function ApiQuickInsert({ open, onClose, onInsert }: ApiQuickInsertProps) {
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState<'All' | ApiBlock['category']>('All');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return API_BLOCKS.filter((block) => {
      if (cat !== 'All' && block.category !== cat) return false;
      if (!q) return true;
      return (
        block.title.toLowerCase().includes(q) ||
        block.summary.toLowerCase().includes(q) ||
        block.code.toLowerCase().includes(q)
      );
    });
  }, [query, cat]);

  if (!open) return null;

  return (
    <aside className="api-drawer" aria-label="API Quick-Insert drawer">
      <div className="api-drawer-header">
        <span className="api-drawer-title">
          <BookOpenIcon size={14} />
          API Quick-Insert
        </span>
        <button
          type="button"
          className="icon-button"
          onClick={onClose}
          aria-label="Close API Quick-Insert drawer"
        >
          <XIcon size={14} />
        </button>
      </div>

      <div className="api-drawer-search">
        <SearchIcon size={13} />
        <input
          type="text"
          className="api-search-input"
          placeholder="Filter blocks, sim.*, actions.*…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>

      <div className="api-cat-row">
        {(['All', 'Building Blocks', 'sim.*', 'actions.*'] as const).map((item) => (
          <button
            key={item}
            type="button"
            className={cat === item ? 'api-cat-pill active' : 'api-cat-pill'}
            onClick={() => setCat(item)}
          >
            {item}
          </button>
        ))}
      </div>

      <div className="api-block-list">
        {filtered.map((block) => (
          <div className="api-block-card" key={block.id}>
            <div className="api-block-top">
              <div>
                <div className="api-block-title">{block.title}</div>
                <div className="api-block-summary">{block.summary}</div>
              </div>
              <button
                type="button"
                className="ghost-button compact-button"
                onClick={() => onInsert(block.code)}
                title="Insert at editor cursor"
              >
                <PlusIcon size={12} />
                Insert
              </button>
            </div>
            <pre className="api-block-code">{block.code}</pre>
          </div>
        ))}
      </div>
    </aside>
  );
}
