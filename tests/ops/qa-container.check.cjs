const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { readFileSync, readdirSync } = require('node:fs');
const { posix, resolve } = require('node:path');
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

test('the production build context keeps the recipe editor ingredient images', () => {
  const uiRoot = 'docs/design/brand-hub-v1.1';
  const directory = uiRoot + '/recipe-ingredients';
  const dockerfile = readFileSync(resolve(root, 'Dockerfile'), 'utf8');
  assert.match(dockerfile, /^COPY docs\/design\/brand-hub-v1\.1 \.\/docs\/design\/brand-hub-v1\.1$/m);
  const rules = readFileSync(resolve(root, '.dockerignore'), 'utf8').split(/\r?\n/)
    .map(line => line.trim()).filter(line => line && !line.startsWith('#'));
  const images = readdirSync(resolve(root, directory)).filter(name => name.endsWith('.webp'));
  assert.ok(images.includes('greek-yogurt.webp'));
  for (const name of images) {
    const relative = directory + '/' + name;
    const parts = relative.split('/');
    const ancestors = parts.map((_, index) => parts.slice(0, index + 1).join('/'));
    const lastRule = rules.findLast(rule => {
      const pattern = rule.replace(/^!?\/?/, '').replace(/\/$/, '');
      return ancestors.some(path => posix.matchesGlob(path, pattern));
    });
    assert.ok(!lastRule || lastRule.startsWith('!'), `Docker build excludes ${relative}`);
  }
});

test('the build and runtime images use the verified Node.js LTS release line', () => {
  const dockerfile = readFileSync(resolve(root, 'Dockerfile'), 'utf8');
  const stages = [...dockerfile.matchAll(/^FROM\s+(\S+)\s+AS\s+(builder|production)\s*$/gm)];
  assert.deepEqual(stages.map(([, image, stage]) => [stage, image]), [
    ['builder', 'node:26-bookworm-slim'],
    ['production', 'node:26-bookworm-slim'],
  ]);
});
