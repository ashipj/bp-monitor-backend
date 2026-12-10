#!/usr/bin/env node
// Lists which of the four SSM parameters exist, by name only. Never reads values.
import { DescribeParametersCommand, SSMClient } from '@aws-sdk/client-ssm';
import { PARAMS, awsConfig, cli } from './lib/common.mjs';

const USAGE = 'Usage: node scripts/check-params.mjs --profile <name>';
const { profile } = cli({}, USAGE);

const ssm = new SSMClient(awsConfig(profile));
const names = Object.values(PARAMS);
const res = await ssm.send(
  new DescribeParametersCommand({ ParameterFilters: [{ Key: 'Name', Option: 'Equals', Values: names }] }),
);
const found = new Map((res.Parameters ?? []).map((p) => [p.Name, p.Type]));

let missing = 0;
for (const name of names) {
  if (found.has(name)) {
    console.log(`present  ${name} (${found.get(name)})`);
  } else {
    console.log(`MISSING  ${name}`);
    missing += 1;
  }
}
console.log(missing === 0 ? 'All parameters present.' : `${missing} parameter(s) missing. Run the setup-secrets skill.`);
process.exit(missing === 0 ? 0 : 2);
