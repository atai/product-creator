import { invalidKey, LIMIT_NAMES, type InvalidLimit } from '@pc/core/spec/limits';
import { t } from '@/i18n';

/** What is wrong with a value of `limits` (spec.size.check R6), in the language of the interface: the name, the value and the rule */
export const invalidText = (i: InvalidLimit): string => t(invalidKey(i.code), { path: `limits.${i.path}`, value: JSON.stringify(i.value) ?? String(i.value), names: LIMIT_NAMES.join(', ') });
