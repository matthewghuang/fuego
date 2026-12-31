export const mexicoPropertyCode = `/**
 * Mexico $300,000 CAD Property Purchase
 * At age 45: withdraw purchase price + 6% closing costs + fideicomiso,
 * buy an illiquid MXN property, model a partial CAD mortgage, and replace
 * rent with predial, HOA/maintenance, and trust-fee expense buckets.
 */
/** @type {FireConfig} */
const config = {
  startAge: 38,
  endAge: 85,
  startYear: 2026,
  stepSize: "year",
  currency: "CAD",
  inflationRate: 0.025,
  swr: 0.04,
  retirementAge: 60,
  seed: 42,
  allocation: { equities: 0.80, bonds: 0.20 },
  fireExpenses: { lean: 45000, standard: 60000, fat: 90000 },
  market: {
    equities: { expectedReturn: 0.075, volatility: 0.16 },
    bonds: { expectedReturn: 0.025, volatility: 0.06 },
    cash: { expectedReturn: 0.01, volatility: 0.01 }
  },
  tax: {
    brackets: [
      { upTo: 55000, rate: 0.20 },
      { upTo: 110000, rate: 0.30 },
      { upTo: 180000, rate: 0.38 },
      { upTo: null, rate: 0.45 }
    ]
  },
  fx: { CAD: 1, USD: 0.74, MXN: 13.5 },
  accounts: [
    { id: "cash", balance: 50000, taxTreatment: "taxable", accessibleAge: 0, cashEquivalent: true },
    { id: "taxable", balance: 240000, taxTreatment: "taxable", accessibleAge: 0 },
    { id: "tfsa", balance: 100000, taxTreatment: "tax_free", accessibleAge: 18 },
    { id: "rrsp", balance: 200000, taxTreatment: "tax_deferred", accessibleAge: 60 }
  ],
  incomes: [
    { id: "salary", amount: 150000, active: true, taxable: true, inflationIndexed: true }
  ],
  expenseBuckets: [
    { id: "rent", amount: 22000, inflationIndexed: true },
    { id: "living", amount: 36000, inflationIndexed: true },
    { id: "travel", amount: 6000, inflationIndexed: true, discretionary: true },
    { id: "healthcare", amount: 6000, inflationIndexed: true }
  ],
  params: [
    {
      id: "buyMexico", type: "toggle", label: "Buy Mexico property", default: true,
      group: "Mexico Property", description: "Turn off to keep renting and skip the purchase."
    },
    {
      id: "propertyName", type: "text", label: "Property label", default: "Mexico property",
      group: "Mexico Property", showIf: { buyMexico: true }
    },
    {
      id: "purchaseAge", type: "slider", label: "Purchase age", default: 45,
      min: 38, max: 55, step: 1, unit: "yrs", group: "Mexico Property",
      showIf: { buyMexico: true }
    },
    {
      id: "propertyPrice", type: "currency", label: "Purchase price", default: 300000,
      min: 100000, max: 600000, step: 5000, currency: "CAD", group: "Mexico Property",
      showIf: { buyMexico: true }
    },
    {
      id: "closingCostPct", type: "percent", label: "Closing costs", default: 0.06,
      min: 0.02, max: 0.12, step: 0.005, group: "Mexico Property",
      showIf: { buyMexico: true }
    },
    {
      id: "fideicomiso", type: "currency", label: "Fideicomiso setup", default: 2500,
      min: 0, max: 10000, step: 100, currency: "CAD", group: "Mexico Property",
      showIf: { buyMexico: true }
    },
    {
      id: "mortgage", type: "currency", label: "Partial mortgage", default: 120000,
      min: 0, max: 300000, step: 5000, currency: "CAD", group: "Mexico Property",
      showIf: { buyMexico: true }
    },
    {
      id: "mortgageRate", type: "percent", label: "Mortgage rate (nominal)", default: 0.065,
      min: 0, max: 0.15, step: 0.005, group: "Mexico Property",
      showIf: { buyMexico: true }
    },
    {
      id: "predialMxn", type: "currency", label: "Predial (annual)", default: 16000,
      min: 0, max: 100000, step: 1000, currency: "MXN", group: "Ongoing Costs",
      showIf: { buyMexico: true }
    },
    {
      id: "hoaMxn", type: "currency", label: "HOA + maintenance (annual)", default: 60000,
      min: 0, max: 300000, step: 1000, currency: "MXN", group: "Ongoing Costs",
      showIf: { buyMexico: true }
    },
    {
      id: "trustFeeUsd", type: "currency", label: "Trust fee (annual)", default: 700,
      min: 0, max: 5000, step: 50, currency: "USD", group: "Ongoing Costs",
      showIf: { buyMexico: true }
    }
  ],
  withdrawalOrder: ["taxable", "tfsa", "rrsp"],
  cashAccount: "cash"
};

const RETIRE_AGE = 60;
const MORTGAGE_YEARS = 15;
const CASH_BUFFER = 50000;

let bought = false;
let hasMortgage = false;
let mortgagePaid = false;

/**
 * @param {FireSim} sim
 * @param {FireActions} actions
 */
function onInit(sim, actions) {
  bought = false;
  hasMortgage = false;
  mortgagePaid = false;
}

/**
 * @param {FireSim} sim
 * @param {FireActions} actions
 */
function onYearStart(sim, actions) {
  if (sim.age >= RETIRE_AGE && sim.phase() !== "retired") {
    actions.setPhase("retired");
    actions.removeIncome("salary");
    actions.markMilestone("Retire in Mexico", { color: "#22c55e" });
    actions.log("Retired in Mexico at age " + sim.age + ".");
  }

  const buyMexico = sim.param("buyMexico") === true;
  const purchaseAge = Number(sim.param("purchaseAge"));
  if (!buyMexico || bought || sim.age < purchaseAge) return;

  const propertyName = String(sim.param("propertyName"));
  const priceCad = Number(sim.param("propertyPrice"));
  const closingPct = Number(sim.param("closingCostPct"));
  const fideicomisoCad = Number(sim.param("fideicomiso"));
  const mortgageRate = Number(sim.param("mortgageRate"));
  const closingCad = priceCad * closingPct;
  const totalCad = priceCad + closingCad + fideicomisoCad;
  const mortgageCad = Math.max(0, Math.min(Number(sim.param("mortgage")), totalCad));
  const equityCad = totalCad - mortgageCad;
  const fx = sim.fxRate("CAD", "MXN");

  const funding = actions.withdrawOrdered(
    ["taxable", "tfsa", "rrsp"],
    equityCad,
    { enforceAccessibleAge: true }
  );
  if (funding.remaining > 0.01) {
    actions.log(
      "Property purchase skipped: short CA$" + funding.remaining.toFixed(0) + " of accessible liquidity.",
      { level: "warn" }
    );
    return;
  }

  // Pay the seller from settlement cash, then record the illiquid asset and mortgage.
  actions.withdraw("cash", equityCad);
  bought = true;

  const priceMxn = priceCad * fx;
  const costBasisMxn = priceMxn + (closingCad + fideicomisoCad) * fx;
  actions.addAsset("mexico-property", priceMxn, 0.035, {
    liquid: false,
    currency: "MXN",
    costBasis: costBasisMxn
  });
  if (mortgageCad > 0) {
    actions.addDebt("mexico-mortgage", mortgageCad, mortgageRate, MORTGAGE_YEARS, {
      currency: "CAD",
      paymentType: "amortizing",
      nominal: true
    });
    hasMortgage = true;
  }

  actions.removeExpenseBucket("rent");
  actions.setExpenseBucket("predial", Number(sim.param("predialMxn")), {
    currency: "MXN",
    inflationIndexed: true
  });
  actions.setExpenseBucket("hoa_maintenance", Number(sim.param("hoaMxn")), {
    currency: "MXN",
    inflationIndexed: true
  });
  actions.setExpenseBucket("fideicomiso", Number(sim.param("trustFeeUsd")), {
    currency: "USD",
    inflationIndexed: true
  });

  actions.markMilestone(propertyName + " purchased", { color: "#f59e0b" });
  actions.log(
    "Purchased " + propertyName + ": CA$" + priceCad.toLocaleString("en-CA") +
    " (MX$" + priceMxn.toLocaleString("en-CA") + " at " + fx.toFixed(2) + " MXN/CAD)" +
    " + " + (closingPct * 100).toFixed(1) + "% closing (CA$" + closingCad.toLocaleString("en-CA") + ")" +
    " + CA$" + fideicomisoCad.toLocaleString("en-CA") + " fideicomiso." +
    " Mortgage CA$" + mortgageCad.toLocaleString("en-CA") + " at " +
    (mortgageRate * 100).toFixed(2) + "% nominal for " + MORTGAGE_YEARS + " years." +
    " Tax withheld on funding: CA$" + funding.taxPaid.toFixed(0) + "."
  );
}

/**
 * @param {FireSim} sim
 * @param {FireActions} actions
 */
function onYearEnd(sim, actions) {
  if (bought && hasMortgage && !mortgagePaid && sim.debtBalance("mexico-mortgage") <= 0.01) {
    mortgagePaid = true;
    actions.markMilestone("Mortgage paid off", { color: "#22c55e" });
    actions.log("Mexico mortgage paid off.");
  }

  const excess = sim.balance("cash") - CASH_BUFFER;
  if (excess > 0) {
    actions.transfer("cash", "taxable", excess * 0.5);
    actions.transfer("cash", "tfsa", excess * 0.25);
    actions.transfer("cash", "rrsp", excess * 0.25);
  }
}
`;
