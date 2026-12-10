#!/usr/bin/env node
// Reads the ApiUrl stack output and writes API_URL into both frontend .env files.
import { CloudFormationClient, DescribeStacksCommand } from '@aws-sdk/client-cloudformation';
import { VARIANTS, awsConfig, cli, envPath, fail, requireFrontendDir, stackOutputs, updateEnv } from './lib/common.mjs';

const USAGE = 'Usage: node scripts/write-api-url.mjs --profile <name> --frontend-dir <path>';
const args = cli({ 'frontend-dir': { type: 'string' } }, USAGE);
const frontendDir = requireFrontendDir(args['frontend-dir']);

const cf = new CloudFormationClient(awsConfig(args.profile));
let outputs;
try {
  outputs = await stackOutputs(cf, DescribeStacksCommand);
} catch {
  fail('Could not read the bp-monitor stack. Is it deployed in ap-south-1 with this profile?');
}
const url = outputs.ApiUrl?.replace(/\/+$/, '');
if (!url) fail('The stack has no ApiUrl output.');

for (const variant of VARIANTS) {
  updateEnv(envPath(frontendDir, variant), { API_URL: url });
  console.log(`API_URL written to .env.${variant}`);
}
