const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { test } = require('node:test');

const root = resolve(__dirname, '../..');

test('Compose routes the published and health-check ports to the application listener', () => {
  const hostPort = '18480';
  const config = execFileSync('docker-compose', [
    '--env-file', '/dev/null', 'config', '--no-env-resolution', '--format', 'json',
  ], {
    cwd: root,
    encoding: 'utf8',
    env: { PATH: process.env.PATH, PORT: hostPort },
  });
  const service = JSON.parse(config).services['dtc-dashboard'];
  const listenerPort = Number(service.environment.PORT);
  assert.equal(service.ports[0].published, hostPort);
  assert.equal(service.ports[0].target, listenerPort);
  assert.ok(service.healthcheck.test.some(arg => arg.includes(`127.0.0.1:${listenerPort}/ready`)));
  const dockerfile = readFileSync(resolve(root, 'Dockerfile'), 'utf8');
  assert.match(dockerfile, /HEALTHCHECK[^\n]*\\\n[^\n]+127\.0\.0\.1:8080\/ready/);
});

test('the build context excludes the local QA runtime directory', () => {
  const rules = readFileSync(resolve(root, '.dockerignore'), 'utf8').split(/\r?\n/);
  assert.ok(rules.includes('.hommio-qa'), 'exclude the entire .hommio-qa directory');
  assert.ok(!rules.some(rule => /^!\/?\.hommio-qa(?:\/|$)/.test(rule)));
});

test('the build and runtime images use the verified Node.js LTS release line', () => {
  const dockerfile = readFileSync(resolve(root, 'Dockerfile'), 'utf8');
  const stages = [...dockerfile.matchAll(/^FROM\s+(\S+)\s+AS\s+(builder|production)\s*$/gm)];
  assert.deepEqual(stages.map(([, image, stage]) => [stage, image]), [
    ['builder', 'node:26-bookworm-slim'],
    ['production', 'node:26-bookworm-slim'],
  ]);
});
