import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const packageJson = JSON.parse(readFileSync('package.json', 'utf8')) as {
  devDependencies?: Record<string, string>;
};
const validatorPackageJson = existsSync('.github/claude-code-validator/package.json')
  ? JSON.parse(readFileSync('.github/claude-code-validator/package.json', 'utf8')) as {
  dependencies?: Record<string, string>;
  }
  : undefined;
const workflow = readFileSync('.github/workflows/deploy-plugin-to-bitbucket.yml', 'utf8');

describe('Bitbucket plugin deployment workflow', () => {
  it('uses an isolated, locked local Claude CLI for strict manifest validation', () => {
    expect(packageJson.devDependencies?.['@anthropic-ai/claude-code']).toBeUndefined();
    expect(validatorPackageJson?.dependencies?.['@anthropic-ai/claude-code']).toBe('2.1.197');
    expect(workflow).toContain('.github-scripts/.github/claude-code-validator/package-lock.json');
    expect(workflow).toContain('.github-scripts/.github/claude-code-validator/node_modules/.bin/claude plugin validate ./verify-build --strict');
    expect(workflow).not.toContain('npx');
    expect(workflow.indexOf('name: Checkout release tag')).toBeLessThan(workflow.indexOf('name: Checkout scripts (default branch)'));
  });

  it('disables install scripts and rebuilds only the explicit native allowlist', () => {
    expect(workflow.match(/npm ci[^\n]*/g)).toEqual([
      'npm ci --ignore-scripts',
      'npm ci --ignore-scripts --no-audit --no-fund',
      'npm ci --prefix .github-scripts/.github/claude-code-validator --ignore-scripts --no-audit --no-fund',
    ]);

    const rebuildCommands = workflow.split('\n').filter((line) => line.includes('npm rebuild'));
    expect(rebuildCommands).toHaveLength(3);
    expect(rebuildCommands[0]).toContain('npm rebuild --foreground-scripts ');
    expect(rebuildCommands[1]).toContain('npm rebuild --foreground-scripts ');
    expect(rebuildCommands[2]).toContain(
      'npm rebuild --prefix .github-scripts/.github/claude-code-validator --foreground-scripts @anthropic-ai/claude-code',
    );
    expect(workflow).not.toContain('npm install');
  });
});
