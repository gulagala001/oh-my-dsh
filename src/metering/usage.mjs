/** Canonical disjoint usage receipts. Unknown is never a measured zero.
 * Reasoning is a subset of output. A provider total can be exact while its
 * billing buckets are incomplete; consumers must choose the required scope.
 */
export const USAGE_FIELDS = Object.freeze(['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'reasoningTokens', 'totalTokens']);
export const tokenNumber = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
export function reportedUsage(usage, hasOutput = false) {
  if (usage?.measurement === 'unknown') return null;
  if (!usage) return null;
  // Legacy clients initialize counters before receiving any receipt. An
  // explicit measurement still takes precedence, including a genuine zero.
  const min = hasOutput && usage.measurement !== 'reported' ? 1 : 0;
  if (!USAGE_FIELDS.some(key => (tokenNumber(usage[key]) ?? -1) >= min)) return null;
  // A nonempty response cannot prove the SDK's zero output initializer. Its
  // derived total cannot prove a complete charge either; retain known input.
  if(usage?.measurement!=='reported'&&hasOutput&&usage?.outputTokens===0)
    return {...usage,outputTokens:undefined,totalTokens:undefined};
  return usage;
}
export function usageReceipt(raw, { hasOutput = false } = {}) {
  const usage = reportedUsage(raw, hasOutput);
  const inputTokens = tokenNumber(usage?.inputTokens), outputTokens = tokenNumber(usage?.outputTokens);
  const cacheReadTokens = tokenNumber(usage?.cacheReadTokens), cacheWriteTokens = tokenNumber(usage?.cacheWriteTokens);
  const reasoningTokens = tokenNumber(usage?.reasoningTokens), total = tokenNumber(usage?.totalTokens);
  const row = measureRowUsage(inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, reasoningTokens, total);
  const inconsistent = !row.valid || Boolean(raw && raw.measurement !== 'unknown'
    && USAGE_FIELDS.some(key => raw[key] != null && tokenNumber(raw[key]) === null));
  const inputTotalTokens = inconsistent ? null : row.inputTotal;
  const totalTokens = inconsistent ? null : total ?? (inputTotalTokens !== null && outputTokens !== null ? inputTotalTokens + outputTokens : null);
  const knownTotalTokens = inconsistent ? null : row.knownTotal;
  return Object.freeze({ inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, reasoningTokens, totalTokens, inputTotalTokens,
    knownInputTokens: inconsistent ? null : row.knownInput, knownTotalTokens,
    complete: totalTokens !== null && inputTotalTokens !== null && outputTokens !== null,
    inconsistent, precision: inconsistent ? 'inconsistent' : totalTokens !== null ? 'reported' : knownTotalTokens !== null ? 'lower-bound' : 'unknown' });
}
export function usageFields(usage) {
  const receipt = usageReceipt(usage);
  return Object.fromEntries(USAGE_FIELDS.map(key => [key, receipt.inconsistent ? null : receipt[key]]));
}

// Additive projection of one receipt. Unknown buckets contribute a known
// subtotal and an uncovered-call count; cache numerator/denominator always
// come from the same complete input measurement.
export function usageContribution(raw, options) {
  const r=usageReceipt(raw,options);
  if(r.inconsistent)return usageContribution(null);
  const cacheMeasured=r.inputTotalTokens !== null && r.inputTotalTokens>0 && r.cacheReadTokens !== null && !r.inconsistent;
  return {
    uncachedInputTokens:r.inputTokens??0,outputTokens:r.outputTokens??0,cacheReadTokens:r.cacheReadTokens??0,cacheWriteTokens:r.cacheWriteTokens??0,
    knownInputTokens:r.knownInputTokens??0,knownTotalTokens:r.knownTotalTokens??0,
    inputUnreported:Number(r.inputTotalTokens===null),totalUnreported:Number(r.totalTokens===null),
    inputBucketUnreported:Number(r.inputTokens===null),outputUnreported:Number(r.outputTokens===null),
    cacheUnreported:Number(r.cacheReadTokens===null),cacheWriteUnreported:Number(r.cacheWriteTokens===null),
    usageUnreported:Number(r.knownTotalTokens===null),inputKnownUnreported:Number(r.knownInputTokens===null),
    calls:1,cacheMeasuredCalls:Number(cacheMeasured),cacheMeasuredInputTokens:cacheMeasured?r.inputTotalTokens:0,
    cacheMeasuredReadTokens:cacheMeasured?r.cacheReadTokens:0,
  };
}
export const USAGE_TOTAL_KEYS=Object.freeze(Object.keys(usageContribution(null)));
export const emptyUsageTotals=()=>Object.fromEntries(USAGE_TOTAL_KEYS.map(key=>[key,0]));
export function replaceUsageContribution(totals,previous,next) {
  return Object.fromEntries(USAGE_TOTAL_KEYS.map(key=>[key,(totals[key]??0)-(previous?.[key]??0)+(next?.[key]??0)]));
}

export function usageTotalsView(totals) {
  const view={...totals};
  if(totals.calls>0){
    for(const [field,missing] of Object.entries({knownTotalTokens:'usageUnreported',knownInputTokens:'inputKnownUnreported'}))
      if(totals[missing]===totals.calls)view[field]=null;
  }
  return view;
}

function isValidBucket(v) { return v === null || (Number.isSafeInteger(v) && v >= 0); }

// Shared by the live receipt path and the streaming ledger. Reasoning is
// included in output and provides a lower bound only when output is absent.
export function measureRowUsage(inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, reasoningTokens, totalTokens, out = {}) {
  const bucketsValid = isValidBucket(inputTokens) && isValidBucket(outputTokens) && isValidBucket(cacheReadTokens)
    && isValidBucket(cacheWriteTokens) && isValidBucket(reasoningTokens) && isValidBucket(totalTokens);
  const subtotal = bucketsValid ? (inputTokens ?? 0) + (cacheReadTokens ?? 0) + (cacheWriteTokens ?? 0) : 0;
  const output = outputTokens ?? reasoningTokens;
  const lower = bucketsValid ? subtotal + (output ?? 0) : 0;
  const split = inputTokens !== null && cacheReadTokens !== null && cacheWriteTokens !== null;
  const valid = bucketsValid && lower <= (totalTokens ?? Number.MAX_SAFE_INTEGER)
    && (totalTokens === null || outputTokens === null || !split || lower === totalTokens)
    && (reasoningTokens === null || outputTokens === null || reasoningTokens <= outputTokens);
  const inputTotal = !valid ? null : totalTokens !== null && outputTokens !== null ? totalTokens - outputTokens : split ? subtotal : null;
  const hasInput = inputTokens !== null || cacheReadTokens !== null || cacheWriteTokens !== null;
  out.valid = valid;
  out.inputTotal = inputTotal;
  out.knownInput = !valid ? null : inputTotal ?? (hasInput ? subtotal : null);
  out.knownTotal = !valid ? null : totalTokens ?? (hasInput || output !== null ? lower : null);
  out.cacheMeasured = inputTotal !== null && inputTotal > 0 && cacheReadTokens !== null;
  return out;
}
