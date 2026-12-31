import type { FireEngine } from './engine';
import type {
  AddAssetOptions,
  AddDebtOptions,
  AllocationWeights,
  ContributeOptions,
  FireActions,
  LogOptions,
  MarkMilestoneOptions,
  SellAssetOptions,
  SetExpenseOptions,
  SetIncomeOptions,
  TaxBracket,
  TransferOptions,
  WithdrawOptions,
  WithdrawOrderedOptions,
} from './types';

/** Binds the public actions API to a live engine instance. */
export function createActions(engine: FireEngine): FireActions {
  const actions: FireActions = {
    contribute(account, amount, options?: ContributeOptions) {
      engine.contribute(account, amount, options);
    },
    withdraw(account, amount, options?: WithdrawOptions) {
      return engine.withdraw(account, amount, options);
    },
    withdrawOrdered(accountOrder, amount, options?: WithdrawOrderedOptions) {
      return engine.withdrawOrdered(accountOrder, amount, options);
    },
    transfer(fromAccount, toAccount, amount, options?: TransferOptions) {
      engine.transfer(fromAccount, toAccount, amount, options);
    },
    rebalance(targetWeights: AllocationWeights) {
      engine.rebalance(targetWeights);
    },

    addAsset(assetId, value, annualAppreciation, options?: AddAssetOptions) {
      engine.addAsset(assetId, value, annualAppreciation, options);
    },
    updateAssetValue(assetId, newValue) {
      engine.updateAssetValue(assetId, newValue);
    },
    sellAsset(assetId, feePct?: number, options?: SellAssetOptions) {
      return engine.sellAsset(assetId, feePct, options);
    },

    addDebt(debtId, principal, annualRate, remainingYears, options?: AddDebtOptions) {
      engine.addDebt(debtId, principal, annualRate, remainingYears, options);
    },
    payDebt(debtId, amount, fromAccount?: string) {
      return engine.payDebt(debtId, amount, fromAccount);
    },
    refinanceDebt(debtId, newAnnualRate, newRemainingYears) {
      engine.refinanceDebt(debtId, newAnnualRate, newRemainingYears);
    },
    forgiveDebt(debtId, amount) {
      engine.forgiveDebt(debtId, amount);
    },

    setIncome(sourceId, amount, options?: SetIncomeOptions) {
      engine.setIncome(sourceId, amount, options);
    },
    removeIncome(sourceId) {
      engine.removeIncome(sourceId);
    },
    setExpenseBucket(bucketId, amount, options?: SetExpenseOptions) {
      engine.setExpenseBucket(bucketId, amount, options);
    },
    removeExpenseBucket(bucketId) {
      engine.removeExpenseBucket(bucketId);
    },
    adjustAnnualExpense(delta, bucketId?: string) {
      engine.adjustAnnualExpense(delta, bucketId);
    },

    setPhase(phaseName) {
      engine.setPhase(phaseName);
    },
    setTaxRate(rate) {
      engine.setTaxRate(rate);
    },
    setTaxBrackets(bracketsArray: TaxBracket[]) {
      engine.setTaxBrackets(bracketsArray);
    },
    setFxRate(fromCurrency, toCurrency, newRate) {
      engine.setFxRate(fromCurrency, toCurrency, newRate);
    },
    setAllocation(weights) {
      engine.setAllocation(weights);
    },

    markMilestone(label, options?: MarkMilestoneOptions) {
      engine.markMilestone(label, options);
    },
    log(message, options?: LogOptions) {
      engine.log(message, options);
    },
  };

  return Object.freeze(actions);
}
