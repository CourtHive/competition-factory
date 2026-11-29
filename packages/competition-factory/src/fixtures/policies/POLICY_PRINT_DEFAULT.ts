import { POLICY_TYPE_PRINT } from '@Constants/policyConstants';

/**
 * @deprecated Retired in 8.0.0. This fixture contains only a policy name, so `attachPolicies` refuses it.
 * A `print` policy with composition values can be attached to a tournament, event or draw.
 * pdf-factory reads those values when it resolves the configuration for a print type.
 */
export const POLICY_PRINT_DEFAULT = {
  [POLICY_TYPE_PRINT]: {
    policyName: 'Default Print Configuration',
  },
};

export default POLICY_PRINT_DEFAULT;
